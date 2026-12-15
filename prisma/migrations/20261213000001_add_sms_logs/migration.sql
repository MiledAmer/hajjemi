CREATE TABLE IF NOT EXISTS "sms_logs" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "sms_logs_sentAt_idx" ON "sms_logs"("sentAt");
