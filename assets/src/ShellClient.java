package appjet.shell;

import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Keeps navigation inside the app, except for external http(s) links. */
public class ShellClient extends WebViewClient {

    private final MainActivity host;

    public ShellClient(MainActivity host) {
        this.host = host;
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
        if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
            MainActivity.openExternal(host, url);
            return true;
        }
        return false;
    }
}
