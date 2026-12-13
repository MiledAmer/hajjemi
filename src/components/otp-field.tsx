import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** SMS code step of the sign-up and login forms (read from the form as "code"). */
export function OtpField({
  onRestart,
  restartLabel = "Modifier le numéro ou renvoyer le code",
}: {
  onRestart: () => void;
  restartLabel?: string;
}) {
  return (
    <div className="space-y-stack-sm">
      <Label htmlFor="code">Code reçu par SMS</Label>
      <Input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        placeholder="123456"
        autoFocus
        className="h-auto rounded-lg py-3"
      />
      <button
        type="button"
        onClick={onRestart}
        className="font-label-sm text-label-sm text-primary hover:underline"
      >
        {restartLabel}
      </button>
    </div>
  );
}
