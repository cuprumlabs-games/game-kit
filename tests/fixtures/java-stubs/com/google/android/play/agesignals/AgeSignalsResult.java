package com.google.android.play.agesignals;
public abstract class AgeSignalsResult {
    public abstract Integer ageLower();
    public abstract Integer ageUpper();
    public abstract Integer ageRangeSource();
    public abstract Integer significantChangeStatus();
    public abstract String installId();
}
