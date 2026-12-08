package appjet.shell;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Vibrator;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * Minimal, dependency-free Android shell reused by every generated app.
 * It renders the AI generated web app packaged inside assets/www/index.html
 * and exposes a small native bridge to JavaScript (window.Android).
 *
 * Compiled once (scripts/build-dex.sh); the resulting classes.dex is reused
 * for every APK so the build server needs no Android SDK at runtime.
 *
 * Note: only named nested classes are used on purpose, which keeps the
 * d8 dexer output stable.
 */
public class MainActivity extends Activity {

    private WebView web;
    private Handler ui;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        ui = new Handler(Looper.getMainLooper());

        web = new WebView(this);
        web.setBackgroundColor(0xFFFFFFFF);
        web.setWebViewClient(new ShellClient(this));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setLoadsImagesAutomatically(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        try {
            s.setAllowFileAccessFromFileURLs(true);
            s.setAllowUniversalAccessFromFileURLs(true);
        } catch (Throwable ignored) {
        }

        web.addJavascriptInterface(new Bridge(), "Android");

        setContentView(web);
        web.loadUrl("file:///android_asset/www/index.html");

        try {
            if (getActionBar() != null) {
                getActionBar().hide();
            }
        } catch (Throwable ignored) {
        }
    }

    /** Opens external http(s) links in the device browser instead of inside the app. */
    static class ShellClient extends WebViewClient {
        private final MainActivity host;

        ShellClient(MainActivity host) {
            this.host = host;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                try {
                    host.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Throwable ignored) {
                }
                return true;
            }
            return false;
        }
    }

    static class ToastTask implements Runnable {
        private final Activity host;
        private final String message;

        ToastTask(Activity host, String message) {
            this.host = host;
            this.message = message;
        }

        public void run() {
            Toast.makeText(host, message, Toast.LENGTH_SHORT).show();
        }
    }

    static class FinishTask implements Runnable {
        private final Activity host;

        FinishTask(Activity host) {
            this.host = host;
        }

        public void run() {
            host.finish();
        }
    }

    /** Native helpers exposed to the generated web app as window.Android.* */
    public class Bridge {

        @JavascriptInterface
        public void toast(String message) {
            ui.post(new ToastTask(MainActivity.this, message == null ? "" : message));
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v != null) {
                    v.vibrate(ms <= 0 ? 30 : ms);
                }
            } catch (Throwable ignored) {
            }
        }

        @JavascriptInterface
        public String get(String key) {
            SharedPreferences p = getSharedPreferences("appjet", 0);
            return p.getString(key == null ? "" : key, "");
        }

        @JavascriptInterface
        public void set(String key, String value) {
            SharedPreferences p = getSharedPreferences("appjet", 0);
            p.edit().putString(key == null ? "" : key, value == null ? "" : value).apply();
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }

        @JavascriptInterface
        public void exit() {
            ui.post(new FinishTask(MainActivity.this));
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
