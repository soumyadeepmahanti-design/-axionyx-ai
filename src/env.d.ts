declare const process: {
  env: {
    GEMINI_API_KEY?: string;
  };
};

declare module 'virtual:gemini-env' {
  export const DEFAULT_GEMINI_API_KEY: string;
}
