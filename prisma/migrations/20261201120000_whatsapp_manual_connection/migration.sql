-- WhatsApp por socio con credenciales manuales (2026-12-01): columnas nuevas en "WhatsappConnection".
-- Aditiva: solo ADD COLUMN (nullable o con DEFAULT); no borra ni cambia tablas, columnas ni datos existentes.
-- AlterTable
ALTER TABLE "WhatsappConnection" ADD COLUMN     "appSecretEncrypted" TEXT,
ADD COLUMN     "connectionMethod" TEXT NOT NULL DEFAULT 'embedded_signup',
ADD COLUMN     "lastVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedName" TEXT,
ADD COLUMN     "webhookOverride" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "webhookSubscribedAt" TIMESTAMP(3),
ADD COLUMN     "webhookVerifyToken" TEXT;

