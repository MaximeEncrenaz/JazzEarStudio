#!/usr/bin/env node
/**
 * Récupération d'un compte admin, en ligne de commande dans le conteneur
 * (jamais par une route web).
 *
 *   node scripts/admin-recover.cjs --identifier moi@exemple.fr --generate
 *   node scripts/admin-recover.cjs --identifier moi@exemple.fr --password "nouveau mot de passe"
 *
 * Remet le mot de passe, réactive le compte et révoque ses sessions. Promeut
 * l'utilisateur en ADMIN s'il n'existe plus aucun admin actif (ou avec --promote).
 */
require("dotenv").config();
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcrypt");

const raw = process.env.DATABASE_URL || "file:./data/dev.db";
if (raw.startsWith("file:") && !path.isAbsolute(raw.slice(5))) {
  process.env.DATABASE_URL = "file:" + path.resolve(__dirname, "..", raw.slice(5));
}

const clientPath = [path.resolve(__dirname, "../dist/generated/client"), path.resolve(__dirname, "../src/generated/client")].find(
  (p) => {
    try {
      require.resolve(p);
      return true;
    } catch {
      return false;
    }
  },
);
const { PrismaClient } = require(clientPath);

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith("--")) continue;
  const key = argv[i].slice(2);
  const next = argv[i + 1];
  if (!next || next.startsWith("--")) args[key] = true;
  else (args[key] = next), i++;
}

const minLength = Number(process.env.PASSWORD_MIN_LENGTH) || 12;

(async () => {
  const identifier = typeof args.identifier === "string" ? args.identifier.trim().toLowerCase() : "";
  if (!identifier) {
    console.error("--identifier <email> manquant");
    process.exit(2);
  }
  let password = typeof args.password === "string" ? args.password : null;
  if (!password && args.generate) password = crypto.randomBytes(18).toString("base64url").slice(0, 20);
  if (!password) {
    console.error('Indiquer --password "<mot de passe>" ou --generate');
    process.exit(2);
  }
  if (password.length < minLength) {
    console.error(`Mot de passe trop court (au moins ${minLength} caractères)`);
    process.exit(2);
  }

  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUnique({ where: { email: identifier } });
    if (!user) {
      console.error("Utilisateur introuvable :", identifier);
      process.exit(1);
    }
    const admins = await prisma.user.count({ where: { role: "ADMIN", isActive: true } });
    const promote = Boolean(args.promote) || admins === 0;
    if (user.role !== "ADMIN" && !promote) {
      console.error("Cet utilisateur n'est pas ADMIN. Ajouter --promote pour le promouvoir.");
      process.exit(1);
    }
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(password, 12),
        isActive: true,
        mustResetPassword: false,
        role: promote ? "ADMIN" : user.role,
        sessionVersion: { increment: 1 },
      },
    });
    await prisma.auditLog.create({ data: { action: "admin_recover_cli", userId: user.id } });
    console.log(`Compte ${user.email} réinitialisé${promote && user.role !== "ADMIN" ? " et promu ADMIN" : ""}.`);
    if (args.generate) console.log(`Nouveau mot de passe : ${password}`);
  } finally {
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
