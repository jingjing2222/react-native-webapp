package com.reactnativewebapp;

import com.facebook.react.BaseReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;
import java.util.Collections;

public final class RNWebAppPackage extends BaseReactPackage {
  @Override
  public NativeModule getModule(String name, ReactApplicationContext context) {
    return RNWebAppModule.NAME.equals(name) ? new RNWebAppModule(context) : null;
  }

  @Override
  public ReactModuleInfoProvider getReactModuleInfoProvider() {
    return () -> Collections.singletonMap(
        RNWebAppModule.NAME,
        new ReactModuleInfo(RNWebAppModule.NAME, RNWebAppModule.class.getName(),
            false, false, false, true));
  }
}
