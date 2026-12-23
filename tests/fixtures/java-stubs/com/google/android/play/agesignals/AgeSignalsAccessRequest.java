package com.google.android.play.agesignals;
public abstract class AgeSignalsAccessRequest {
    public static Builder builder() { return null; }
    public abstract static class Builder {
        public abstract Builder setActivity(android.app.Activity activity);
        public abstract AgeSignalsAccessRequest build();
    }
}
