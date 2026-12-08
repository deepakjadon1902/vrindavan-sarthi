package com.vrindavansarthi.app;

import android.os.Bundle;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AuthSessionPlugin.class);
        WindowCompat.enableEdgeToEdge(getWindow());
        super.onCreate(savedInstanceState);
    }
}
