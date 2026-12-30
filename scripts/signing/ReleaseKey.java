import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.Signature;
import java.util.Base64;
import java.util.Properties;

/**
 * Uses the Android signing key, found just as apps/mobile/android/app/build.gradle finds it, without the key ever leaving this
 * program. (Java, because the build has it anyway and it reads every kind of keystore; run as `java ReleaseKey.java`.)
 *
 *   public <android folder>          prints the public key
 *   sign   <android folder> <file>   prints the signature of the file (SHA512withRSA), as base64
 */
public class ReleaseKey {
  public static void main(String[] args) {
    try {
      run(args);
    } catch (Exception e) {
      // (never the settings: they hold the password)
      System.err.println("The signing key could not be used: " + e.getMessage());
      System.exit(1);
    }
  }

  static void run(String[] args) throws Exception {
    File android = new File(args[1]);
    Properties props = new Properties();
    File settings = new File(android, "keystore.properties");
    if (settings.exists()) try (InputStream in = new FileInputStream(settings)) { props.load(in); }
    char[] storePassword = need(props, "CAVE_KEYSTORE_PASSWORD", "storePassword").toCharArray();
    char[] keyPassword = need(props, "CAVE_KEY_PASSWORD", "keyPassword").toCharArray();
    String alias = need(props, "CAVE_KEY_ALIAS", "keyAlias");

    byte[] bytes;
    String b64 = System.getenv("CAVE_KEYSTORE_B64");
    if (b64 != null && !b64.isEmpty()) bytes = Base64.getMimeDecoder().decode(b64);
    else {
      File file = new File(need(props, "CAVE_KEYSTORE_FILE", "storeFile"));
      if (!file.isAbsolute()) {
        File top = new File(android, file.getPath());
        file = top.exists() ? top : new File(new File(android, "app"), file.getPath());
      }
      if (!file.exists()) throw new Exception("there is no file " + file);
      bytes = Files.readAllBytes(file.toPath());
    }
    // the two kinds of keystore: the old one starts with FEEDFEED
    boolean jks = bytes.length > 4 && (bytes[0] & 0xff) == 0xfe && (bytes[1] & 0xff) == 0xed;
    KeyStore store = KeyStore.getInstance(jks ? "JKS" : "PKCS12");
    store.load(new ByteArrayInputStream(bytes), storePassword);
    if (store.getCertificate(alias) == null) throw new Exception("there is no key called " + alias + " in the keystore");

    if (args[0].equals("public")) {
      System.out.println("-----BEGIN PUBLIC KEY-----");
      System.out.println(Base64.getMimeEncoder(64, new byte[] {'\n'}).encodeToString(store.getCertificate(alias).getPublicKey().getEncoded()));
      System.out.println("-----END PUBLIC KEY-----");
    } else {
      Signature s = Signature.getInstance("SHA512withRSA");
      s.initSign((PrivateKey) store.getKey(alias, keyPassword));
      s.update(Files.readAllBytes(Path.of(args[2])));
      System.out.println(Base64.getEncoder().encodeToString(s.sign()));
    }
  }

  static String need(Properties props, String env, String name) throws Exception {
    String v = System.getenv(env);
    if (v == null || v.isEmpty()) v = props.getProperty(name);
    if (v == null || v.isEmpty()) throw new Exception(name + " is not set (keystore.properties or " + env + ")");
    return v;
  }
}
