package com.tiktokrace.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public class NodeService extends Service {
    static {
        System.loadLibrary("native-lib");
    }

    public native int startNode(String projectDir, String mainJs);
    private Thread worker;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (Build.VERSION.SDK_INT >= 26) {
            String chId = "race_channel";
            NotificationChannel ch = new NotificationChannel(chId, "TikTok Race", NotificationManager.IMPORTANCE_LOW);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
            Notification n = new Notification.Builder(this, chId)
                .setContentTitle("سباق الدول شغال")
                .setContentText("السيرفر المحلي يعمل بالخلفية")
                .setSmallIcon(android.R.drawable.ic_media_play)
                .build();
            startForeground(1, n);
        }

        if (worker == null || !worker.isAlive()) {
            worker = new Thread(() -> {
                try {
                    File dest = new File(getFilesDir(), "nodejs-project");
                    if (!dest.exists()) {
                        dest.mkdirs();
                        unzipProject(dest);
                    }
                    String mainJs = new File(dest, "main.js").getAbsolutePath();
                    startNode(dest.getAbsolutePath(), mainJs);
                } catch (Exception e) {
                    Log.e("NodeService", "Error", e);
                }
                stopSelf();
            });
            worker.start();
        }
        return START_STICKY;
    }

    private void unzipProject(File dest) throws Exception {
        try (InputStream is = getAssets().open("project.zip");
             ZipInputStream zis = new ZipInputStream(is)) {
            ZipEntry entry;
            byte[] buffer = new byte[8192];
            while ((entry = zis.getNextEntry()) != null) {
                File outFile = new File(dest, entry.getName());
                if (entry.isDirectory()) {
                    outFile.mkdirs();
                } else {
                    outFile.getParentFile().mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int len;
                        while ((len = zis.read(buffer)) > 0) fos.write(buffer, 0, len);
                    }
                }
            }
        }
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
