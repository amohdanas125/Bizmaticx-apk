package com.bizmaticx.portal;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        createNotificationChannels();
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .build();

        registerVoiceChannel(
                manager,
                "bizmaticx_payment_due_v1",
                "Payment Due Voice (EN + HI)",
                "Spoken English & Hindi BizmaticX payment reminders",
                R.raw.payment_due_voice,
                audioAttributes
        );
        registerVoiceChannel(
                manager,
                "bizmaticx_payment_due_en_v1",
                "Payment Due Voice (English)",
                "Spoken English BizmaticX payment reminders",
                R.raw.payment_due_en,
                audioAttributes
        );
        registerVoiceChannel(
                manager,
                "bizmaticx_payment_due_hi_v1",
                "Payment Due Voice (Hindi)",
                "Spoken Hindi BizmaticX payment reminders",
                R.raw.payment_due_hi,
                audioAttributes
        );

        NotificationChannel generalChannel = new NotificationChannel(
                "bizmaticx_alerts_v1",
                "General Portal Alerts",
                NotificationManager.IMPORTANCE_DEFAULT
        );
        generalChannel.setDescription("Deliverables, receipts, and support updates");
        generalChannel.setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                audioAttributes
        );
        manager.createNotificationChannel(generalChannel);

        NotificationChannel silentChannel = new NotificationChannel(
                "bizmaticx_silent_v1",
                "Muted Portal Alerts",
                NotificationManager.IMPORTANCE_LOW
        );
        silentChannel.setDescription("Muted notifications when sound is disabled");
        silentChannel.setSound(null, null);
        manager.createNotificationChannel(silentChannel);
    }

    private void registerVoiceChannel(
            NotificationManager manager,
            String channelId,
            String name,
            String description,
            int rawResId,
            AudioAttributes audioAttributes
    ) {
        NotificationChannel channel = new NotificationChannel(
                channelId,
                name,
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(description);
        channel.enableVibration(true);
        Uri soundUri = Uri.parse(
                ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + getPackageName() + "/" + rawResId
        );
        channel.setSound(soundUri, audioAttributes);
        manager.createNotificationChannel(channel);
    }
}
