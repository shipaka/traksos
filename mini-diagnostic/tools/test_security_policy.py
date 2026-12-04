"""Static baseline checks; not a substitute for signed release or device testing."""
from pathlib import Path
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ANDROID = "{http://schemas.android.com/apk/res/android}"

class SecurityPolicyTest(unittest.TestCase):
    def test_manifest_minimal_surface(self):
        manifest = ET.parse(ROOT / "app/src/main/AndroidManifest.xml").getroot()
        app = manifest.find("application")
        self.assertIsNotNone(app)
        self.assertEqual("false", app.attrib[ANDROID+"allowBackup"])
        self.assertEqual("false", app.attrib[ANDROID+"fullBackupContent"])
        self.assertEqual("false", app.attrib[ANDROID+"usesCleartextTraffic"])
        self.assertEqual("@xml/data_extraction_rules", app.attrib[ANDROID+"dataExtractionRules"])
        permissions = {p.attrib[ANDROID+"name"] for p in manifest.findall("uses-permission")}
        expected = {"android.permission.INTERNET", "android.permission.ACCESS_NETWORK_STATE",
                    "android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION",
                    "android.permission.BLUETOOTH", "android.permission.BLUETOOTH_ADMIN",
                    "android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_CONNECT",
                    # Runtime opt-in for the pilot APK release notification, not an ECU permission.
                    "android.permission.POST_NOTIFICATIONS",
                    # User-started retained Bluetooth transport only.
                    "android.permission.FOREGROUND_SERVICE",
                    "android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE"}
        self.assertEqual(expected, permissions)
        for permission in manifest.findall("uses-permission"):
            if permission.attrib[ANDROID+"name"] in {"android.permission.BLUETOOTH",
                    "android.permission.BLUETOOTH_ADMIN", "android.permission.ACCESS_FINE_LOCATION"}:
                self.assertEqual("30", permission.attrib[ANDROID+"maxSdkVersion"])
        tools = "{http://schemas.android.com/tools}"
        for receiver in ("androidx.work.impl.diagnostics.DiagnosticsReceiver",
                         "androidx.profileinstaller.ProfileInstallReceiver"):
            element = next((e for e in app.findall("receiver") if e.get(ANDROID+"name") == receiver), None)
            self.assertIsNotNone(element)
            self.assertEqual("remove", element.get(tools+"node"))
        for component in app:
            if component.tag in ("activity","activity-alias","service","receiver","provider"):
                if component.attrib.get(ANDROID+"exported") == "true":
                    self.assertEqual(".MainActivity", component.attrib[ANDROID+"name"])
                    self.assertEqual("activity", component.tag)
    def test_spp_service_is_private_and_connected_device_only(self):
        manifest = ET.parse(ROOT / "app/src/main/AndroidManifest.xml").getroot()
        app = manifest.find("application")
        services = app.findall("service")
        self.assertEqual(1, len(services))
        service = services[0]
        self.assertEqual(".MiniSppForegroundService", service.get(ANDROID+"name"))
        self.assertEqual("false", service.get(ANDROID+"exported"))
        self.assertEqual("connectedDevice", service.get(ANDROID+"foregroundServiceType"))
        self.assertIsNone(service.find("intent-filter"))
    def test_backup_exclusions(self):
        rules = ET.parse(ROOT / "app/src/main/res/xml/data_extraction_rules.xml").getroot()
        domains = {"root","file","database","sharedpref","external","device_root",
                   "device_file","device_database","device_sharedpref"}
        for kind in ("cloud-backup","device-transfer"):
            self.assertEqual(domains,{e.attrib["domain"] for e in rules.find(kind).findall("exclude") if e.attrib["path"]=="."})
    def test_release_defaults(self):
        gradle = (ROOT / "app/build.gradle.kts").read_text()
        for setting in ("isDebuggable = false","isMinifyEnabled = true","isShrinkResources = true",
                        "TRAKSOS_MINI_KEYSTORE","Incomplete Mini Diagnostic release signing environment"):
            self.assertIn(setting,gradle)
        self.assertNotIn('signingConfigs.getByName("debug")',gradle)

if __name__ == "__main__":
    unittest.main()
