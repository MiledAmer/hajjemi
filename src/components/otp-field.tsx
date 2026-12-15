import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Code step of the sign-up and login forms (read from the form as "code"). */
export function OtpField({
  onRestart,
  restartLabel = "Modifier le numéro ou renvoyer le code",
  label = "Code reçu par SMS",
}: {
  onRestart: () => void;
  restartLabel?: string;
  label?: string;
}) {
  return (
    <div className="space-y-stack-sm">
      <Label htmlFor="code">{label}</Label>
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
