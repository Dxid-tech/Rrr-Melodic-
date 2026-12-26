package app.melodic.player;

import android.app.Application;
import android.content.Context;

/**
 * Melodic Protected Application entry point.
 * Initializes core security invariants, anti-tamper shields, and native audio bridge.
 */
public class MelodicApplication extends Application {
    @Override
    protected void attachBaseContext(Context base) {
        super.attachBaseContext(base);
        AppProtection.init(this);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        AppProtection.init(this);
        MelodicNativeApi.init(this);
    }
}
