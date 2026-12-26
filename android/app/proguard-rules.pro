# ==============================================================================
# Melodic Android Security & Protection Rules (R8 / ProGuard FullMode)
# Tightened keep rules, class repackaging, debug info & verbose log stripping
# ==============================================================================

# Code shrinking & obfuscation optimizations
-repackageclasses 'app.melodic.protected'
-allowaccessmodification
-mergeinterfacesaggressively
-overloadaggressively
-optimizationpasses 5
-dontusemixedcaseclassnames

# Strip source file names and line number tables to hinder decompilation
-keepattributes !SourceFile,!LineNumberTable,!LocalVariableTable,!LocalVariableTypeTable

# Strip verbose and debug Android logs from compiled bytecode
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
}

# Capacitor Core & Bridge Activity (required for JS/native plugin bridge)
-keep class com.getcapacitor.** { *; }
-keep interface com.getcapacitor.** { *; }
-keep class * extends com.getcapacitor.BridgeActivity {
    public <init>();
    protected void onCreate(android.os.Bundle);
}
-keep class * extends com.getcapacitor.Plugin {
    public <init>();
}
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public *;
}

# Preserve Android manifest component entrypoints only (internals remain obfuscated)
-keep class app.melodic.player.MelodicApplication {
    public <init>();
    public void onCreate();
}

-keep class app.melodic.player.MainActivity {
    public <init>();
    public void onCreate(android.os.Bundle);
    public boolean enterPipModeIfSupported(int, int);
}

-keep class app.melodic.player.MediaPlaybackService {
    public <init>();
    public void onCreate();
    public int onStartCommand(android.content.Intent, int, int);
    public android.os.IBinder onBind(android.content.Intent);
    public void onDestroy();
    public void onTaskRemoved(android.content.Intent);
}

-keep class app.melodic.player.MelodicAudioPlugin {
    public <init>();
    @com.getcapacitor.PluginMethod public *;
}

# AppProtection, MelodicNativeApi, and MelodicLoopbackServer are invoked directly
# in Java and intentionally NOT kept so R8 obfuscates & repackages them into
# app.melodic.protected.*

# Javascript Interface annotations must be kept for WebView bridge
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# FFmpeg-Kit Audio and native codecs
-keep class com.arthenica.ffmpegkit.** { *; }
-keep class com.arthenica.smartexception.** { *; }
-dontwarn com.arthenica.ffmpegkit.**
-dontwarn com.arthenica.smartexception.**

# AndroidX & JSON library suppression
-dontwarn androidx.**
-dontwarn org.json.**
