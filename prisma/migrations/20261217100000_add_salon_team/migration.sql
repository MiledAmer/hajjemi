-- Co-workers of a SALON-plan owner.
ALTER TABLE "barber_profiles" ADD COLUMN "salonOwnerId" TEXT;

CREATE INDEX "barber_profiles_salonOwnerId_idx" ON "barber_profiles"("salonOwnerId");

ALTER TABLE "barber_profiles" ADD CONSTRAINT "barber_profiles_salonOwnerId_fkey" FOREIGN KEY ("salonOwnerId") REFERENCES "barber_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
