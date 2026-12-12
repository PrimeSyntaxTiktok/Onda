package com.primesyntax.onda;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OndaNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
