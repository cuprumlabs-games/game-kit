package com.google.android.play.agesignals;
import com.google.android.gms.tasks.Task;
public interface AgeSignalsManager {
    Task<AgeSignalsAccessResult> requestAgeSignalsAccess(AgeSignalsAccessRequest request);
    Task<AgeSignalsResult> checkAgeSignals(AgeSignalsRequest request);
}
