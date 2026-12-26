package app.melodic.player;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.os.Build;
import android.os.Debug;
import java.io.BufferedReader;
import java.io.FileReader;
import java.security.MessageDigest;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Melodic App Protection & Integrity Guard.
 * Performs real runtime checks:
 *  - Package identity verification
 *  - APK signing certificate SHA-256 verification
 *  - R8 / ProGuard obfuscation & repackaging verification
 *  - Debugger attachment & debuggable flag inspection
 *  - Common instrumentation framework (Frida / Xposed / Substrate) detection
 */
public final class AppProtection {
    // Expected SHA-256 fingerprint of android/app/melodic-debug.keystore
    private static final String EXPECTED_CERT_SHA256 =
            "d2cebdacaa0e183cd5a5cf6cd5a3b3eb7652f9fb954f0c1fff5346eb93f47c97";

    private static volatile boolean initialized = false;
    private static volatile boolean packageValid = false;
    private static volatile boolean signatureValid = false;
    private static volatile boolean obfuscated = false;
    private static volatile boolean debuggable = false;
    private static volatile boolean debuggerDetected = false;
    private static volatile boolean hookDetected = false;
    private static volatile boolean tampered = false;
    private static volatile String observedCertSha256 = "";
    private static volatile String checkError = "";

    private AppProtection() {}

    public static synchronized void init(Context context) {
        if (initialized || context == null) return;
        initialized = true;

        try {
            Context appCtx = context.getApplicationContext();
            if (appCtx == null) appCtx = context;
            PackageManager pm = appCtx.getPackageManager();
            String packageName = appCtx.getPackageName();

            // 1. Verify package identity
            packageValid = "app.melodic.player".equals(packageName)
                    || "app.melodic.player.preview".equals(packageName);

            // 2. Verify APK signing certificate SHA-256
            signatureValid = verifySigningCertificate(pm, packageName);

            // 3. Verify real R8 / ProGuard repackaging/obfuscation
            String currentClassName = AppProtection.class.getName();
            obfuscated = !currentClassName.equals("app.melodic.player.AppProtection");

            // 4. Inspect debuggable flag & active debugger
            ApplicationInfo appInfo = appCtx.getApplicationInfo();
            debuggable = appInfo != null && (appInfo.flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
            debuggerDetected = Debug.isDebuggerConnected() || Debug.waitingForDebugger();

            // 5. Inspect common dynamic instrumentation / hooking frameworks
            hookDetected = detectHookingFrameworks();

            tampered = !packageValid || !signatureValid || hookDetected || debuggerDetected;
        } catch (Throwable t) {
            checkError = t.getClass().getSimpleName();
            tampered = !packageValid;
        }
    }

    private static boolean verifySigningCertificate(PackageManager pm, String packageName) {
        if (pm == null || packageName == null || packageName.isEmpty()) {
            return false;
        }
        try {
            Signature[] signatures = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo info = pm.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES);
                SigningInfo signingInfo = info != null ? info.signingInfo : null;
                if (signingInfo != null) {
                    signatures = signingInfo.hasMultipleSigners()
                            ? signingInfo.getApkContentsSigners()
                            : signingInfo.getSigningCertificateHistory();
                }
            } else {
                PackageInfo info = pm.getPackageInfo(packageName, PackageManager.GET_SIGNATURES);
                signatures = info != null ? info.signatures : null;
            }
            if (signatures == null || signatures.length == 0) {
                return false;
            }
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            for (Signature sig : signatures) {
                if (sig == null) continue;
                byte[] digest = md.digest(sig.toByteArray());
                String hex = toLowerHex(digest);
                if (observedCertSha256.isEmpty()) {
                    observedCertSha256 = hex;
                }
                if (EXPECTED_CERT_SHA256.equals(hex)) {
                    observedCertSha256 = hex;
                    return true;
                }
            }
            return false;
        } catch (Throwable t) {
            checkError = t.getClass().getSimpleName();
            return false;
        }
    }

    private static boolean detectHookingFrameworks() {
        // Known Xposed / LSPosed / Substrate classes
        String[] suspiciousClasses = new String[] {
            "de.robv.android.xposed.XposedBridge",
            "de.robv.android.xposed.XposedHelpers",
            "com.saurik.substrate.MS$2"
        };
        for (String cls : suspiciousClasses) {
            try {
                Class.forName(cls, false, AppProtection.class.getClassLoader());
                return true;
            } catch (ClassNotFoundException ignored) {
                // Not present
            } catch (Throwable ignored) {
                // Ignore loader errors
            }
        }

        // Inspect loaded memory maps for Frida / Xposed / Substrate artifacts
        BufferedReader reader = null;
        try {
            reader = new BufferedReader(new FileReader("/proc/self/maps"));
            String line;
            int inspected = 0;
            while ((line = reader.readLine()) != null && inspected < 4000) {
                inspected++;
                String lower = line.toLowerCase(Locale.ROOT);
                if (lower.contains("frida-agent")
                        || lower.contains("frida-gadget")
                        || lower.contains("libfrida")
                        || lower.contains("xposedbridge")
                        || lower.contains("lsposed")
                        || lower.contains("libsubstrate")) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
            // /proc/self/maps unreadable on restricted kernels
        } finally {
            if (reader != null) {
                try {
                    reader.close();
                } catch (Throwable ignored) {}
            }
        }
        return false;
    }

    private static String toLowerHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            int v = b & 0xff;
            if (v < 16) sb.append('0');
            sb.append(Integer.toHexString(v));
        }
        return sb.toString();
    }

    public static boolean isProtectionActive() {
        boolean runtimeDebugger = Debug.isDebuggerConnected() || Debug.waitingForDebugger();
        return initialized && packageValid && signatureValid && !hookDetected && !runtimeDebugger;
    }

    public static JSONObject getProtectionSummary() {
        boolean runtimeDebugger = debuggerDetected || Debug.isDebuggerConnected() || Debug.waitingForDebugger();
        boolean active = initialized && packageValid && signatureValid && !hookDetected && !runtimeDebugger;
        boolean effectiveTampered = tampered || runtimeDebugger;
        JSONObject obj = new JSONObject();
        try {
            obj.put("active", active);
            obj.put("protected", active);
            obj.put("obfuscated", obfuscated);
            obj.put("signatureValid", signatureValid);
            obj.put("packageValid", packageValid);
            obj.put("debuggable", debuggable);
            obj.put("debuggerDetected", runtimeDebugger);
            obj.put("hookDetected", hookDetected);
            obj.put("tampered", effectiveTampered);
            obj.put("certSha256Prefix", observedCertSha256.length() >= 12 ? observedCertSha256.substring(0, 12) : observedCertSha256);
            obj.put("mode", obfuscated ? "R8 FullMode + Signature/Anti-Tamper" : "Signature/Anti-Tamper (R8 off)");
            obj.put("platform", "android-native");
            obj.put("sdk", Build.VERSION.SDK_INT);
            if (!checkError.isEmpty()) {
                obj.put("error", checkError);
            }
        } catch (Exception ignored) {}
        return obj;
    }
}
