package com.macaroonie.office.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/**
 * A home screen widget of Macaroonie Office: a layout whose buttons open the
 * app at something (startCore.js has the list). What it shows never changes
 * and holds nothing about the business, so there is nothing to refresh and
 * nothing for someone else to read on a locked or borrowed phone.
 */
abstract class OfficeWidget extends AppWidgetProvider {
  /** The widget's layout with its buttons set (starts()). */
  abstract RemoteViews draw(Context context);

  @Override
  public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
    RemoteViews views = draw(context);
    for (int id : ids) manager.updateAppWidget(id, views);
  }

  /** A tap on the button opens the app at what. */
  static void starts(Context context, RemoteViews views, int button, String what) {
    // The action makes each button's PendingIntent its own (extras alone wouldn't).
    Intent open = new Intent(context, WidgetStartActivity.class)
        .setAction(WidgetStartActivity.ACTION + what)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    views.setOnClickPendingIntent(button, PendingIntent.getActivity(context, 0, open,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
  }
}
