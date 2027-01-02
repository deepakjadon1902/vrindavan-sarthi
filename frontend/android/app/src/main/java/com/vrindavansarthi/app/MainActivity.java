package com.vrindavansarthi.app;

import android.os.Bundle;
import android.util.Log;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;
import com.google.firebase.FirebaseApp;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "VrindavanSarthi";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        // Capacitor's PushNotifications plugin calls FirebaseMessaging directly.
        // Explicitly initialize Firebase first so a Play/Gradle variant cannot
        // reach PushNotifications.register() with an uninitialized default app.
        try {
            FirebaseApp.initializeApp(this);
        } catch (RuntimeException error) {
            // Keep the app launchable for diagnostics; the build guard prevents
            // a normal release from being produced without google-services.json.
            Log.e(TAG, "Firebase initialization failed", error);
        }
        registerPlugin(AuthSessionPlugin.class);
        registerPlugin(BookingAlarmPlugin.class);
        WindowCompat.enableEdgeToEdge(getWindow());
        super.onCreate(savedInstanceState);
    }
}
