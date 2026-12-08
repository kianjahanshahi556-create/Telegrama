package appjet.shell;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;

/**
 * Native helpers exposed to the generated web app as window.Android.*
 * Everything degrades gracefully when a device does not support a feature.
 */
public class Bridge {

    private final Activity host;

    public Bridge(Activity host) {
        this.host = host;
    }

    @JavascriptInterface
    public void toast(String message) {
        host.runOnUiThread(new ToastTask(host, message == null ? "" : message));
    }

    @JavascriptInterface
    public void vibrate(int ms) {
        try {
            Vibrator v = (Vibrator) host.getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null) {
                v.vibrate(ms <= 0 ? 30 : ms);
            }
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public String get(String key) {
        SharedPreferences p = host.getSharedPreferences("appjet", 0);
        return p.getString(key == null ? "" : key, "");
    }

    @JavascriptInterface
    public void set(String key, String value) {
        SharedPreferences p = host.getSharedPreferences("appjet", 0);
        p.edit().putString(key == null ? "" : key, value == null ? "" : value).apply();
    }

    @JavascriptInterface
    public String platform() {
        return "android";
    }

    @JavascriptInterface
    public void exit() {
        host.runOnUiThread(new FinishTask(host));
    }
}
