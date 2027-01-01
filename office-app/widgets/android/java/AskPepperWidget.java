package com.macaroonie.office.widgets;

import android.content.Context;
import android.widget.RemoteViews;
import com.macaroonie.office.R;

/** Ask Pepper: the box opens Pepper ready to type, the microphone opens it listening. */
public class AskPepperWidget extends OfficeWidget {
  @Override
  RemoteViews draw(Context context) {
    RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_ask_pepper);
    starts(context, views, R.id.widget_ask, "ask");
    starts(context, views, R.id.widget_talk, "talk");
    return views;
  }
}
