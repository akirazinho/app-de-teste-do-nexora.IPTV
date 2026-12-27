import { isNative } from './native';

/** Página dos aplicativos (Windows, Linux e Android). Troque aqui se mudar o repositório. */
export const APPS_URL = 'https://github.com/akirazinho/app-de-teste-do-nexora.IPTV/releases/latest';

/** Dentro do próprio aplicativo o botão não faz sentido. */
export const showApps = (): boolean => !isNative();

export function openApps(): void {
  const a = document.createElement('a');
  a.href = APPS_URL; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
}
