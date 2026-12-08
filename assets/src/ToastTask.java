package appjet.shell;

import android.app.Activity;
import android.widget.Toast;

/** Shows a short toast on the UI thread. */
public class ToastTask implements Runnable {

    private final Activity host;
    private final String message;

    public ToastTask(Activity host, String message) {
        this.host = host;
        this.message = message;
    }

    public void run() {
        Toast.makeText(host, message, Toast.LENGTH_SHORT).show();
    }
}
