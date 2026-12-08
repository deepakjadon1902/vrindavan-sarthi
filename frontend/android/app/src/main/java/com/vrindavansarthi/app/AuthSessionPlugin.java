package com.vrindavansarthi.app;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.UUID;

@CapacitorPlugin(name = "AuthSession")
public class AuthSessionPlugin extends Plugin {
    private static final String STATE = "state";
    private static final String ACTIVE = "active:";
    private static final String REVOKED = "revoked:";
    private static boolean writeUnconfirmed;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences("native_auth_session", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void read(PluginCall call) {
        synchronized (AuthSessionPlugin.class) {
            try {
                if (writeUnconfirmed) {
                    call.reject("Android session storage is unavailable.");
                    return;
                }
                String state = preferences().getString(STATE, "");
                boolean active = state.startsWith(ACTIVE);
                String generation = active ? state.substring(ACTIVE.length()) : state;
                JSObject result = new JSObject();
                result.put("generation", generation);
                result.put("active", active);
                call.resolve(result);
            } catch (RuntimeException failure) {
                call.reject("Android session storage is unavailable.");
            }
        }
    }

    @PluginMethod
    public void activate(PluginCall call) {
        String generation = call.getString("generation", "");
        try {
            if (generation == null || !UUID.fromString(generation).toString().equals(generation)) {
                throw new IllegalArgumentException();
            }
        } catch (IllegalArgumentException failure) {
            call.reject("Invalid Android session generation.");
            return;
        }
        write(call, ACTIVE + generation, generation, REVOKED + generation);
    }

    @PluginMethod
    public void revoke(PluginCall call) {
        // A fresh value forces a disk write even when a failed commit changed the cached state.
        String generation = UUID.randomUUID().toString();
        write(call, REVOKED + generation, generation, null);
    }

    private void write(PluginCall call, String state, String generation, String expected) {
        synchronized (AuthSessionPlugin.class) {
            try {
                SharedPreferences preferences = preferences();
                if (expected != null && (writeUnconfirmed || !expected.equals(preferences.getString(STATE, "")))) {
                    call.reject("Android sign-in was superseded.");
                    return;
                }
                writeUnconfirmed = true;
                if (preferences.edit().putString(STATE, state).commit()) {
                    writeUnconfirmed = false;
                    JSObject result = new JSObject();
                    result.put("generation", generation);
                    call.resolve(result);
                    return;
                }
            } catch (RuntimeException failure) {
                writeUnconfirmed = true;
            }
            call.reject("Android session state could not be saved.");
        }
    }
}
