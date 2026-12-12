-keepattributes *Annotation*
-keepattributes Signature
-keep class com.nitro.hotspot.data.model.** { *; }
-keep class com.nitro.hotspot.data.local.** { *; }
-keepclassmembers class * extends androidx.room.RoomDatabase { *; }
-keepclassmembers class * {
    @com.google.firebase.firestore.PropertyName <fields>;
    @com.google.firebase.firestore.PropertyName <methods>;
}
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn com.google.mlkit.**
