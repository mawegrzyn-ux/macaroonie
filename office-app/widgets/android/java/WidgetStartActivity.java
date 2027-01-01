package com.macaroonie.office.widgets;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/**
 * Where a widget's button lands: it shows nothing, opens the app with
 * macaroonie-office://start/<what>?at=<now> and goes. The time is why it
 * exists: Android hands the app the address it was last opened with again
 * when it is brought back from Recents after being closed, and without the
 * time the camera or the microphone would open by itself then. startCore.js
 * leaves an address older than a minute alone. Not exported: only our own
 * widgets reach it.
 */
public class WidgetStartActivity extends Activity {
  static final String ACTION = "com.macaroonie.office.start.";

  @Override
  protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    String action = getIntent().getAction();
    if (action != null && action.startsWith(ACTION)) {
      Uri address = Uri.parse("macaroonie-office://start/" + action.substring(ACTION.length())
          + "?at=" + System.currentTimeMillis());
      startActivity(new Intent(Intent.ACTION_VIEW, address)
          .setClassName(this, getPackageName() + ".MainActivity")
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }
    finish();
  }
}
