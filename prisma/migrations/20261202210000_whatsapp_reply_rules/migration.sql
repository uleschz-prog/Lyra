-- Aditiva: reglas de respuesta de Vega por conexión de WhatsApp (modo, contactos, pausa por respuesta manual).
-- Las conexiones existentes quedan en replyMode = ALL (comportamiento anterior); no se borra ni se modifica ningún dato.

-- CreateEnum
CREATE TYPE "WhatsappReplyMode" AS ENUM ('ALL', 'ALLOWLIST', 'BLOCKLIST');

-- AlterTable
ALTER TABLE "WhatsappConnection" ADD COLUMN     "handoffHours" INTEGER NOT NULL DEFAULT 12,
ADD COLUMN     "replyMode" "WhatsappReplyMode" NOT NULL DEFAULT 'ALL';

-- AlterTable
ALTER TABLE "WhatsappChat" ADD COLUMN     "lastOwnerMessageAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "WhatsappReplyContact" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsappReplyContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappReplyContact_connectionId_phone_key" ON "WhatsappReplyContact"("connectionId", "phone");

-- AddForeignKey
ALTER TABLE "WhatsappReplyContact" ADD CONSTRAINT "WhatsappReplyContact_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "WhatsappConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

