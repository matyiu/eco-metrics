//go:build linux && cgo

package main

/*
#cgo pkg-config: gtk+-3.0
#include <gtk/gtk.h>

static int ecometrics_dialog_attempts = 0;
static int ecometrics_dialog_width = 560;
static int ecometrics_dialog_height = 660;

static gboolean ecometrics_apply_dialog_hint_cb(gpointer data) {
    (void)data;
    GList *toplevels = gtk_window_list_toplevels();
    gboolean found = FALSE;

    for (GList *l = toplevels; l != NULL; l = l->next) {
        GtkWindow *win = GTK_WINDOW(l->data);
        if (!GTK_IS_WINDOW(win)) {
            continue;
        }
        if (gtk_window_get_window_type(win) != GTK_WINDOW_TOPLEVEL) {
            continue;
        }

        // Only remap once if the window is not already typed as a dialog, so
        // WMs like i3wm process the initial MapRequest with _NET_WM_WINDOW_TYPE_DIALOG
        // and open it at the intended default size instead of any prior tiled size.
        if (gtk_window_get_type_hint(win) != GDK_WINDOW_TYPE_HINT_DIALOG) {
            gboolean was_mapped = gtk_widget_get_mapped(GTK_WIDGET(win));
            if (was_mapped) {
                gtk_widget_hide(GTK_WIDGET(win));
            }
            gtk_window_set_type_hint(win, GDK_WINDOW_TYPE_HINT_DIALOG);
            gtk_window_set_default_size(win, ecometrics_dialog_width, ecometrics_dialog_height);
            gtk_window_resize(win, ecometrics_dialog_width, ecometrics_dialog_height);
            gtk_window_set_position(win, GTK_WIN_POS_CENTER);
            gtk_widget_show_all(GTK_WIDGET(win));
            gtk_window_present(win);
        }
        found = TRUE;
    }
    g_list_free(toplevels);

    if (found) {
        return G_SOURCE_REMOVE;
    }
    ecometrics_dialog_attempts++;
    if (ecometrics_dialog_attempts >= 50) {
        return G_SOURCE_REMOVE;
    }
    return G_SOURCE_CONTINUE;
}

static void ecometrics_schedule_dialog_hint(void) {
    ecometrics_dialog_attempts = 0;
    g_idle_add(ecometrics_apply_dialog_hint_cb, NULL);
}
*/
import "C"

import "context"

// showAsDialogWindow applies GDK_WINDOW_TYPE_HINT_DIALOG (_NET_WM_WINDOW_TYPE_DIALOG)
// and centers the Wails GTK window so i3wm, Sway, Qt-based DEs (KDE Plasma/KWin,
// LXQt/Openbox), and GTK DEs open it as a floating, resizable dialog without
// modifying user dotfiles.
func showAsDialogWindow(_ context.Context) {
	C.ecometrics_schedule_dialog_hint()
}
