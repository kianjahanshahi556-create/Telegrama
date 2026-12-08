package appjet.shell;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.webkit.WebSettings;
import android.webkit.WebView;

/**
 * Minimal, dependency-free Android shell reused by every generated app.
 * It renders the AI generated web app packaged inside assets/www/index.html
 * and exposes a small native bridge to JavaScript (window.Android).
 *
 * Compiled once (scripts/build-dex.sh); the resulting classes.dex is reused
 * for every APK, so the build server needs no Android SDK at runtime.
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

        web.addJavascriptInterface(new Bridge(this), "Android");

        setContentView(web);
        web.loadUrl("file:///android_asset/www/index.html");

        try {
            if (getActionBar() != null) {
                getActionBar().hide();
            }
        } catch (Throwable ignored) {
        }
    }

    Handler ui() {
        return ui;
    }

    WebView web() {
        return web;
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

    /** Opens external http(s) links in the device browser instead of inside the app. */
    public static void openExternal(Activity host, String url) {
        try {
            host.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Throwable ignored) {
        }
    }
}
