/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_APP_TITLE?: string;
}

interface Window {
  __CRM_API_URL__?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
