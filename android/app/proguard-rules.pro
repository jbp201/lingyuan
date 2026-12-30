# Capacitor registers annotated plugin entry points and lifecycle methods via reflection.
-keepattributes RuntimeVisibleAnnotations,AnnotationDefault
-keep class com.lingyuan.workbench.LingyuanPlugin { *; }
-keep class com.lingyuan.workbench.RecordingPlugin { *; }
-keep class com.lingyuan.workbench.ReadAloudPlugin { *; }

# MlKitComponentDiscoveryService discovers these classes through manifest
# metadata and invokes the no-argument constructors by reflection.
-keep class com.google.mlkit.common.internal.CommonComponentRegistrar { public <init>(); }
-keep class com.google.mlkit.vision.common.internal.VisionCommonRegistrar { public <init>(); }
-keep class com.google.mlkit.vision.text.internal.TextRegistrar { public <init>(); }
