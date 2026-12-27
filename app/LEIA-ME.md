# Nexora IPTV como aplicativo (Android e PC)

Dentro do aplicativo o navegador interno **não aplica CORS e aceita `http://`**, então o proxy da Vercel não é usado: o app fala direto com o servidor do catálogo, das listas e dos canais. O site na Vercel continua igual.

Tudo desta pasta fica fora do build do site (a Vercel ignora). Rode os comandos **dentro da pasta `app/`**.

## Jeito mais fácil: o GitHub gera os arquivos (Windows .exe, Linux e APK)
No repositório: aba **Actions** → **Gerar aplicativos** → **Run workflow**. Em uns 10 a 15 minutos, abra a execução e baixe em **Artifacts**: `Nexora-IPTV-Windows` (.exe portátil), `Nexora-IPTV-Linux` (.AppImage) e `Nexora-IPTV-Android` (.apk). Não precisa instalar nada no seu PC.

## 0. Compilar o site (para gerar no seu PC) (uma vez, e de novo quando mudar o código)
```
cd app
npm run site
```

## PC (Linux / Windows) com Electron
```
npm install
npm run desktop            # abre o app para testar
npm run desktop:linux      # gera app/dist-app/*.AppImage
npm run desktop:windows    # gera o .exe portátil (no Arch precisa de wine; o mais fácil é rodar no próprio Windows)
```
- F11 = tela cheia, F5 = recarregar.
- Referer e User-Agent que o catálogo pede para um canal são aplicados enquanto o canal toca.
- Suas configurações ficam guardadas por endereço e porta (`127.0.0.1:47321`). Se a porta estiver ocupada, o app usa outra e as configurações não acompanham. Use Ajustes → Sistema → backup para levar dados.

## Android (APK) no Arch Linux
1. Java 17 e Android SDK:
   ```
   sudo pacman -S jdk17-openjdk
   yay -S android-sdk-cmdline-tools-latest android-sdk-platform-tools   # ou instale o Android Studio (AUR: android-studio)
   export ANDROID_HOME=/opt/android-sdk
   sdkmanager --licenses
   sdkmanager "platforms;android-34" "build-tools;34.0.0"
   ```
   Se houver vários Java: `sudo archlinux-java set java-17-openjdk`.
2. Gerar o APK:
   ```
   npm install
   npm run android:apk
   ```
   Saída: `app/android/app/build/outputs/apk/debug/app-debug.apk`. Copie para o celular e instale (permita "fontes desconhecidas"). No PC: `adb install app-debug.apk`.
   Alternativa: `npm run android:abrir` abre no Android Studio (Build → Build APK).
3. O script `android:preparar` já libera `http://` (cleartext) e a rotação de tela no manifesto.

O que o app Android usa: Capacitor com `CapacitorHttp` ligado (os pedidos `fetch` e `XMLHttpRequest`, inclusive os do hls.js, saem pela rede nativa do Android, sem CORS) e `allowMixedContent`.

## Observações
- É um app novo: as configurações (endereços do catálogo, favoritos, progresso) começam vazias. Use Ajustes → Sistema → backup no site e restaure no app.
- O APK gerado é de *debug* (assinado com a chave de testes), serve para instalar direto. Para publicar na Play Store é preciso assinar com a sua própria chave.
- Atualizar o app: `npm run site` e depois `npm run android:apk` (ou `desktop:linux`) de novo.
