package pl.venom.xr;

import android.app.*;
import android.content.Intent;
import android.os.*;
import android.util.Log;
import java.io.*;
import java.net.*;
import java.util.concurrent.*;

public final class Bridge extends Service {
    private final ExecutorService workers = new ThreadPoolExecutor(0, 20, 20, TimeUnit.SECONDS,
        new SynchronousQueue<>());
    private final Handler timer = new Handler(Looper.getMainLooper());
    private volatile long lastUse;
    private volatile ServerSocket listener;
    private volatile Relay relay;
    private final Runnable idle = new Runnable() {
        public void run() {
            if (SystemClock.elapsedRealtime() - lastUse > 600000) stopSelf();
            else timer.postDelayed(this, 30000);
        }
    };

    final class Local extends Binder { Bridge get() { return Bridge.this; } }
    @Override public IBinder onBind(Intent intent) { return new Local(); }
    @Override public int onStartCommand(Intent intent, int flags, int id) {
        lastUse = SystemClock.elapsedRealtime();
        return START_NOT_STICKY;
    }

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("wifi", "Venom XR",
            NotificationManager.IMPORTANCE_LOW));
        startForeground(1, new Notification.Builder(this, "wifi")
            .setSmallIcon(getApplicationInfo().icon).setContentTitle("Venom XR")
            .setContentText("Połączenie z Venomem przez Wi-Fi").setOngoing(true).build());
        lastUse = SystemClock.elapsedRealtime();
        timer.postDelayed(idle, 30000);
    }

    synchronized String launchUrl() throws IOException {
        lastUse = SystemClock.elapsedRealtime();
        Relay.probe();
        if (listener == null || listener.isClosed()) {
            // Keep the WebXR permission origin stable between app launches.
            ServerSocket socket = new ServerSocket(39463, 16, InetAddress.getByName("127.0.0.1"));
            listener = socket;
            relay = new Relay(socket.getLocalPort(), name -> getAssets().open(name));
            new Thread(() -> accept(socket)).start();
        }
        Log.i("VenomXR", "Wi-Fi HTTPS ready");
        return relay.ticket();
    }

    private void accept(ServerSocket server) {
        try (ServerSocket socket = server) {
            while (!socket.isClosed()) {
                Socket client = socket.accept();
                try {
                    workers.execute(() -> serve(client));
                } catch (RejectedExecutionException full) {
                    client.close();
                }
            }
        } catch (IOException e) {
            if (server == listener) Log.w("VenomXR", "Listener stopped", e);
        }
    }

    private void serve(Socket client) {
        try (Socket socket = client) {
            socket.setSoTimeout(6000);
            socket.setTcpNoDelay(true);
            relay.handle(socket.getInputStream(), socket.getOutputStream(),
                () -> lastUse = SystemClock.elapsedRealtime());
        } catch (IOException | IllegalArgumentException ignored) {
            // Browser cancellations and malformed requests close this connection only.
        }
    }

    @Override public void onDestroy() {
        timer.removeCallbacks(idle);
        ServerSocket server = listener;
        listener = null;
        if (server != null) try { server.close(); } catch (IOException ignored) {}
        workers.shutdownNow();
        super.onDestroy();
    }
}
