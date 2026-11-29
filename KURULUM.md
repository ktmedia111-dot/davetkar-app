# Davetkar Yönetim — kurulum ve kullanım

Rezervasyon, takvim, kasa (tahsilat/gider), iş akışı (görev listesi) ve müşteri/WhatsApp programı.
Telefon ve bilgisayarda aynı uygulama çalışır; internet yokken de açılır ve kayıt alır.

## Nasıl çalışır
- **Program dosyaları** (bu klasör) GitHub Pages'te yayınlanır → telefonda ve Mac'te tarayıcıdan açılıp "Ana Ekrana Ekle" ile uygulama gibi kurulur.
- **Veriler** her cihazda saklanır ve **gizli (private) bir GitHub deposundaki `data.json`** ile eşitlenir. İki cihaz aynı veriyi görür. GitHub her değişikliğin geçmişini tutar (yanlış silmede eski sürüme dönülebilir).
- Program dosyalarında hiçbir müşteri verisi yoktur; veri deposu ayrı ve gizlidir.

## 1. Programı yayınlama (bir kez)
1. GitHub'da **public** bir depo açın: `davetkar-app`. Bu klasördeki dosyaları içine yükleyin (`KURULUM.md` dahil, gizli bilgi yok).
2. Depo → Settings → Pages → Branch: `main` / root → Save.
3. Birkaç dakika sonra adres: `https://KULLANICIADI.github.io/davetkar-app/`

## 2. Veri deposu ve anahtar (bir kez)
1. GitHub'da **private** bir depo açın: `davetkar-veri` (boş kalabilir).
2. Profil → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
   - Repository access: **Only select repositories** → `davetkar-veri`
   - Permissions → Repository permissions → **Contents: Read and write**
   - Süre: en uzun seçenek; bitmeden önce yenileyin (takvime not alın).
3. Token'ı kimseyle paylaşmayın. Yalnız uygulamanın Ayarlar ekranına girilir.

## 3. Her cihazda (telefon, Mac)
1. Adresi açın. iPhone: Safari → Paylaş → **Ana Ekrana Ekle**. Android: Chrome → ⋮ → **Uygulamayı yükle**. Mac: Chrome/Safari → **Dock'a ekle / Uygulama olarak yükle**.
2. Uygulama → **Ayarlar** → GitHub kullanıcı adı, `davetkar-veri`, token → **Kaydet ve eşitle**.
3. Sol alttaki (telefonda sağ üst) nokta: yeşil = eşitlendi, sarı = gönderilmeyi bekliyor, kırmızı = hata (dokunun, Ayarlar'da açıklaması yazar).

## Yedek
- Cihaz her gün otomatik yedek alır (son 14 gün): Ayarlar → Günlük yedekler.
- Ayda bir **Ayarlar → Yedek dosyası indir** yapıp dosyayı bir yere saklayın.
- GitHub'daki `davetkar-veri` deposunun "History" bölümünde her kaydın geçmişi durur.

## Güncelleme yaparken
Dosyaları değiştirip `davetkar-app` deposuna yükleyin; `sw.js` içindeki `CACHE` sürüm adını artırın (ör. `davetkar-v1.0.1`). Uygulama bir sonraki açılışta yeni sürüme geçer. Veriler etkilenmez.

## Teknik not
Dış kütüphane, sunucu ya da derleme adımı yoktur (düz HTML/CSS/JavaScript) — yıllarca bakım istemeden çalışması için.
Veri biçimi: `data.json` → `customers`, `events`, `payments`, `expenses`, `settings`. Silinen kayıtlar `deleted: true` olarak işaretlenir ki eşitlemede geri gelmesin.
