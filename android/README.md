# PUSO Android (vo WebView) - ban 1.1.0

App chi la vo mo PUSO dang chay tren laptop (CHAY_PUSO.bat). Giao dien va tai khoan nam tren may chu, khong nam trong APK.

## Build bang Android Studio (khuyen dung)
1. Cai Android Studio, chon File > Open va mo thu muc nay, doi Gradle sync xong.
2. Menu Build > Select Build Variant > chon `release` cho module `app`.
3. Build > Build Bundle(s) / APK(s) > Build APK(s).
4. File nam o `app/build/outputs/apk/release/app-release.apk`. Gui sang dien thoai de cai (cho phep cai tu nguon khong ro).

## Build khong can Android Studio
Day thu muc nay len GitHub (repo rieng tu), vao tab Actions > Build APK > Run workflow, tai artifact `PUSO-apk`.

## Su dung
- Lan dau mo app se hoi dia chi may chu: nhap IP laptop (cua so CHAY_PUSO.bat hien `https://192.168.x.x:8443`).
- Doi wifi thi IP doi: app bao loi va co nut **Doi dia chi**. Co the giu nut Back de doi dia chi bat cu luc nao.
- Lan dau ket noi, app hien dau van tay chung chi (SHA-256) de ban xac nhan. Sau do app chi tin dung chung chi do. Neu xoa du lieu/cai lai PUSO tren laptop, chung chi doi va app se hoi lai.

## Khac ban 1.0.1
- Khong con chap nhan moi chung chi SSL (truoc day `proceed()` voi moi loi).
- Khong debuggable, tat cleartext, tat file access, chan mixed content.
- Camera, micro, vi tri chi cap cho dung may chu PUSO. Lien ket ngoai mo bang app khac.
- Dia chi may chu nhap duoc, khong gan cung 192.168.1.23.
- Ban release ky bang khoa debug, chi de cai noi bo; muon len Google Play can tao keystore rieng.
