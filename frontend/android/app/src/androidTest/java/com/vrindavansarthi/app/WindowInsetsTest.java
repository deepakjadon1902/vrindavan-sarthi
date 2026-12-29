package com.vrindavansarthi.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.view.View;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class WindowInsetsTest {
    @Test
    public void webViewFitsInsideVisibleSystemBarsAndCutouts() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            InstrumentationRegistry.getInstrumentation().waitForIdleSync();
            scenario.onActivity(activity -> {
                assertEquals("com.vrindavansarthi.app", activity.getPackageName());
                View decor = activity.getWindow().getDecorView();
                WebView webView = activity.getBridge().getWebView();
                WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(decor);
                assertNotNull("The window should have received insets", insets);
                Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                int[] windowOrigin = new int[2];
                int[] viewportOrigin = new int[2];
                decor.getLocationInWindow(windowOrigin);
                webView.getLocationInWindow(viewportOrigin);
                int viewportLeft = viewportOrigin[0] - windowOrigin[0];
                int viewportTop = viewportOrigin[1] - windowOrigin[1];
                assertTrue("Web content should have nonzero size", webView.getHeight() > 0);
                assertTrue("Web content should clear the left inset", viewportLeft >= bars.left);
                assertTrue("Web content should clear the status bar", viewportTop >= bars.top);
                assertTrue("Web content should clear the right inset",
                    viewportLeft + webView.getWidth() <= decor.getWidth() - bars.right);
                assertTrue("Web content should clear the navigation bar",
                    viewportTop + webView.getHeight() <= decor.getHeight() - bars.bottom);
            });
        }
    }
}
