package appjet.shell;

import android.app.Activity;

/** Closes the app when the web app calls Android.exit(). */
public class FinishTask implements Runnable {

    private final Activity host;

    public FinishTask(Activity host) {
        this.host = host;
    }

    public void run() {
        host.finish();
    }
}
