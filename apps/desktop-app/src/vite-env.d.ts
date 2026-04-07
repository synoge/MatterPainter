/// <reference types="vite/client" />

declare global {
  interface Window {
    matterPainter?: {
      loadMarketplaceState(): Promise<string | null>;
      saveMarketplaceState(data: string): Promise<{
        ok: boolean;
        filePath?: string;
      }>;
      saveFile(
        defaultPath: string,
        data: number[] | string,
        options?: {
          filters?: Array<{ name: string; extensions: string[] }>;
          encoding?: "binary" | "utf8";
        }
      ): Promise<{
        canceled: boolean;
        filePath?: string;
      }>;
      openFile(
        filters?: Array<{ name: string; extensions: string[] }>
      ): Promise<{
        canceled: boolean;
        filePath?: string;
        data?: string;
      }>;
    };
  }
}

export {};
