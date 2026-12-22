package com.cuprumlabs.agesignals;

// game-kit: Play Age Signals bridge for Capacitor (JS: Capacitor.Plugins.AgeSignals, see src/age.js).
// Installed into a game by `node node_modules/game-kit/tools/install-age-signals.mjs`
// as android/app/src/main/java/com/cuprumlabs/agesignals/AgeSignalsPlugin.java.
// Requires: implementation 'com.google.android.play:age-signals:0.0.6' and minSdkVersion >= 24.
//
// The age range only goes back to the game's JS on this device. Nothing is stored or sent.
// Every failure resolves with { status: "ERROR", errorCode } so the game keeps today's behaviour.

import android.app.Activity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.agesignals.AgeSignalsAccessRequest;
import com.google.android.play.agesignals.AgeSignalsAccessResult;
import com.google.android.play.agesignals.AgeSignalsException;
import com.google.android.play.agesignals.AgeSignalsManager;
import com.google.android.play.agesignals.AgeSignalsManagerFactory;
import com.google.android.play.agesignals.AgeSignalsRequest;
import com.google.android.play.agesignals.AgeSignalsResult;
import com.google.android.play.agesignals.model.AgeSignalsErrorCode;
import com.google.android.play.agesignals.model.AgeSignalsStatus;

@CapacitorPlugin(name = "AgeSignals")
public class AgeSignalsPlugin extends Plugin {

    private AgeSignalsManager manager;

    private AgeSignalsManager manager() {
        if (manager == null) {
            manager = AgeSignalsManagerFactory.create(getContext().getApplicationContext());
        }
        return manager;
    }

    /**
     * check({ prompt?: boolean }) →
     *   { status: "SHARED", ageLower?, ageUpper?, ageRangeSource?, significantChangeStatus? }
     *   { status: "NOT_SHARED" | "VERIFICATION_REQUIRED" | "UNSPECIFIED" }
     *   { status: "ERROR", errorCode }
     */
    @PluginMethod
    public void check(PluginCall call) {
        final AgeSignalsManager m;
        final AgeSignalsAccessRequest accessRequest;
        try {
            m = manager();
            AgeSignalsAccessRequest.Builder builder = AgeSignalsAccessRequest.builder();
            Activity activity = getActivity();
            // With an Activity, Play can show its own age-sharing prompt when required.
            if (call.getBoolean("prompt", true) && activity != null) builder.setActivity(activity);
            accessRequest = builder.build();
        } catch (Exception e) {
            resolveError(call, e);
            return;
        }

        m.requestAgeSignalsAccess(accessRequest)
            .addOnSuccessListener(accessResult -> onAccess(call, m, accessResult))
            .addOnFailureListener(e -> resolveError(call, e));
    }

    private void onAccess(PluginCall call, AgeSignalsManager m, AgeSignalsAccessResult accessResult) {
        Integer status = accessResult == null ? null : accessResult.ageSignalsStatus();
        if (status == null || status != AgeSignalsStatus.SHARED) {
            JSObject ret = new JSObject();
            if (status != null && status == AgeSignalsStatus.NOT_SHARED) ret.put("status", "NOT_SHARED");
            else if (status != null && status == AgeSignalsStatus.VERIFICATION_REQUIRED) ret.put("status", "VERIFICATION_REQUIRED");
            else ret.put("status", "UNSPECIFIED");
            call.resolve(ret);
            return;
        }
        try {
            m.checkAgeSignals(AgeSignalsRequest.builder().build())
                .addOnSuccessListener(result -> call.resolve(toJs(result)))
                .addOnFailureListener(e -> resolveError(call, e));
        } catch (Exception e) {
            resolveError(call, e);
        }
    }

    private static JSObject toJs(AgeSignalsResult result) {
        JSObject ret = new JSObject();
        ret.put("status", "SHARED");
        if (result == null) return ret;
        // installId and approval dates are intentionally not passed to JS: the game does not need them.
        putIfNotNull(ret, "ageLower", result.ageLower());
        putIfNotNull(ret, "ageUpper", result.ageUpper());
        putIfNotNull(ret, "ageRangeSource", result.ageRangeSource());
        putIfNotNull(ret, "significantChangeStatus", result.significantChangeStatus());
        return ret;
    }

    private static void putIfNotNull(JSObject obj, String key, Integer value) {
        if (value != null) obj.put(key, value.intValue());
    }

    private static void resolveError(PluginCall call, Exception e) {
        int code = e instanceof AgeSignalsException
            ? ((AgeSignalsException) e).getErrorCode()
            : AgeSignalsErrorCode.INTERNAL_ERROR;
        JSObject ret = new JSObject();
        ret.put("status", "ERROR");
        ret.put("errorCode", code);
        call.resolve(ret);
    }
}
