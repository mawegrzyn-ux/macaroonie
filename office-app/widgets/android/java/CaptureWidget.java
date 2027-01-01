package com.macaroonie.office.widgets;

import android.content.Context;
import android.widget.RemoteViews;
import com.macaroonie.office.R;

/** Capture: the four ways in of the app's Capture window, one tap each. */
public class CaptureWidget extends OfficeWidget {
  @Override
  RemoteViews draw(Context context) {
    RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_capture);
    starts(context, views, R.id.widget_photo, "photo");
    starts(context, views, R.id.widget_phone, "phone");
    starts(context, views, R.id.widget_voice, "voice");
    starts(context, views, R.id.widget_text, "text");
    return views;
  }
}
