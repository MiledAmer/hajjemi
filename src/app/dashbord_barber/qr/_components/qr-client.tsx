"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, Download, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LogoWithName } from "@/components/logo";
import { renderQrPoster } from "@/lib/qr-poster";

export function QrClient({
  slug,
  businessName,
}: {
  slug: string;
  businessName: string;
}) {
  const router = useRouter();
  // The printable A4 poster (PNG data URL), shown as the preview and
  // downloaded as-is.
  const [dataUrl, setDataUrl] = useState<string>("");
  const [posterError, setPosterError] = useState<string | null>(null);
  const [publicUrl, setPublicUrl] = useState<string>("");
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Absolute link to the barber's public page — built from the live origin so
  // the QR works whatever domain the app is served from.
  useEffect(() => {
    const url = `${window.location.origin}/barber/${slug}`;
    setPublicUrl(url);
    renderQrPoster({ url, businessName })
      .then(setDataUrl)
      .catch((e: unknown) => {
        console.error("QR poster generation failed:", e);
        setPosterError("Impossible de générer l'affiche. Rechargez la page.");
      });
  }, [slug, businessName]);

  function download() {
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `hajjemi-affiche-a4-${businessName.replace(/\s+/g, "-").toLowerCase()}.png`;
    a.click();
  }

  // Camera scan via the native BarcodeDetector — no library. On a match that
  // points at a /barber/ page we navigate there.
  // ponytail: BarcodeDetector is Chromium/Android-only; Safari/Firefox show the
  // error message. Add a JS decoder fallback only if those browsers matter.
  useEffect(() => {
    if (!scanning) return;
    const Detector = (
      window as unknown as {
        BarcodeDetector?: new (o: object) => {
          detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]>;
        };
      }
    ).BarcodeDetector;
    if (!Detector) {
      setScanError("Scan non supporté sur ce navigateur.");
      return;
    }
    const detector = new Detector({ formats: ["qr_code"] });
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const tick = async () => {
          if (stopped || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const hit = codes.find((c) => c.rawValue.includes("/barber/"));
            if (hit) {
              const path = new URL(hit.rawValue).pathname;
              stop();
              router.push(path);
              return;
            }
          } catch {
            /* transient decode errors — keep scanning */
          }
          raf = requestAnimationFrame(() => void tick());
        };
        void tick();
      } catch {
        setScanError("Accès caméra refusé.");
      }
    }

    function stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    }

    void start();
    return stop;
  }, [scanning, router]);

  return (
    <div className="bg-background text-on-background min-h-screen">
      <header className="bg-surface px-container-margin sticky top-0 z-40 flex h-16 items-center gap-3 shadow-sm">
        <button type="button" aria-label="Retour" onClick={() => router.back()}>
          <ArrowLeft className="size-6" />
        </button>
        <LogoWithName size="sm" />
      </header>

      <main className="px-container-margin pt-stack-lg mx-auto w-full max-w-md pb-20">
        <h1 className="font-headline-md text-headline-md mb-stack-md">
          Partager via QR Code
        </h1>
        <Card className="p-gutter gap-stack-lg flex flex-col items-center rounded-2xl">
          <p className="text-on-surface-variant font-body-md text-center">
            Affiche A4 prête à imprimer pour{" "}
            <span className="text-on-surface font-bold">{businessName}</span>.
            Vos clients scannent le code pour ouvrir votre page.
          </p>

          {dataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={dataUrl}
              alt="Affiche A4 avec le QR Code du barbier"
              className="border-outline-variant aspect-[210/297] w-full max-w-72 rounded-lg border"
            />
          ) : posterError ? null : (
            <div className="bg-surface-container aspect-[210/297] w-full max-w-72 animate-pulse rounded-lg" />
          )}
          {posterError && (
            <p
              className="text-destructive font-body-md text-center"
              role="alert"
            >
              {posterError}
            </p>
          )}

          <p className="text-on-surface-variant font-label-sm text-center break-all">
            {publicUrl}
          </p>

          <div className="gap-gutter flex w-full">
            <Button
              onClick={() => {
                setScanError(null);
                setScanning(true);
              }}
              variant="outline"
              className="border-outline h-auto flex-1 gap-2 rounded-lg py-3 font-bold"
            >
              <Camera className="size-5" />
              Scanner
            </Button>
            <Button
              onClick={download}
              disabled={!dataUrl}
              className="bg-primary text-on-primary h-auto flex-1 gap-2 rounded-lg py-3 font-bold"
            >
              <Download className="size-5" />
              Affiche A4
            </Button>
          </div>
        </Card>
      </main>

      {scanning && (
        <div className="bg-background/95 fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-6">
          <button
            type="button"
            aria-label="Fermer"
            onClick={() => setScanning(false)}
            className="absolute top-6 right-6"
          >
            <X className="size-7" />
          </button>
          {scanError ? (
            <p className="text-destructive font-body-md text-center">
              {scanError}
            </p>
          ) : (
            <>
              <video
                ref={videoRef}
                muted
                playsInline
                className="border-primary aspect-square w-full max-w-sm rounded-2xl border-2 object-cover"
              />
              <p className="text-on-surface-variant font-body-md text-center">
                Pointez la caméra vers un QR Code Hajjem.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
