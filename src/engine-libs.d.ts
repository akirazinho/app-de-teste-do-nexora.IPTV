// Apelidos definidos em vite.config.ts: apontam para o pacote real quando ele está instalado, ou para um stub que avisa.
declare module 'shaka-browser' { const shaka: unknown; export default shaka; }
declare module 'mpegts-browser' { const mpegts: unknown; export default mpegts; }
