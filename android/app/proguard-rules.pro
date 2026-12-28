# Keep TripExpense JS bridge methods intact if minification is enabled later
-keepclassmembers class com.tripexpense.app.TripExpenseJsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
