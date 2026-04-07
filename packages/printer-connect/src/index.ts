import {
  defaultPrinterProfiles,
  type PrinterProfile
} from "@matterpainter/engine-core";

export interface PrinterCard {
  id: string;
  displayName: string;
  ecosystem: "Bambu" | "Anycubic";
  status: "ready" | "idle" | "offline";
  connection: "lan-beta";
  profile: PrinterProfile;
}

export interface NativePrintJobRequest {
  printerId: string;
  fileName: string;
  materialCount: number;
}

export interface NativePrintJobResult {
  accepted: boolean;
  jobId: string;
  status: "queued" | "sent" | "rejected";
  summary: string;
}

export function getSupportedPrinters(): PrinterCard[] {
  return defaultPrinterProfiles.map((profile) => ({
    id: profile.printerId,
    displayName: profile.displayName,
    ecosystem: profile.printerId.startsWith("bambu") ? "Bambu" : "Anycubic",
    status: "ready",
    connection: "lan-beta",
    profile
  }));
}

export async function sendNativePrintJob(
  request: NativePrintJobRequest
): Promise<NativePrintJobResult> {
  const printer = getSupportedPrinters().find((candidate) => candidate.id === request.printerId);

  if (!printer || printer.status === "offline") {
    return {
      accepted: false,
      jobId: `job-${Date.now()}`,
      status: "rejected",
      summary: `Printer ${request.printerId} is not reachable for beta LAN transport.`
    };
  }

  return {
    accepted: true,
    jobId: `job-${Date.now()}`,
    status: printer.ecosystem === "Bambu" ? "sent" : "queued",
    summary:
      printer.ecosystem === "Bambu"
        ? `Sent ${request.fileName} directly to ${printer.displayName} over beta LAN transport.`
        : `Queued ${request.fileName} for ${printer.displayName}; finalize in the device workflow.`
  };
}
