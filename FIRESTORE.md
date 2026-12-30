# Escalas no Firebase/Firestore

Escolhido em vez de Supabase: mesmo projeto e login Google do Firebase, sem limite de projetos gratis.

## Modelo
`ministries/{id}` com subcolecoes `members` (status pending/approved, role leader/admin/member),
`schedules`, `scheduleMembers`, `songs` (chave titulo+artista normalizada, sem duplicar),
`scheduleSongs` (ordem + tomDefinido = playlist) e `availability`.
Regras em `firestore.rules`: so membro aprovado ve o ministerio; lider aprova membros.

## Passos no console (Pablo)
1. Firebase Console > projeto do Escalas > Firestore Database > Criar banco (modo producao, regiao southamerica-east1 se houver).
2. Firestore > Regras: colar `firestore.rules` e publicar.
3. Authentication > Sign-in method: Google ativado (ja usado pelo app).
4. Configuracao web publica do projeto `escalalouvor-4161c` ja vem como padrao no codigo; variaveis `VITE_FIREBASE_*` substituem se presentes. Firestore ligado por padrao (`VITE_USE_FIRESTORE=false` desliga).
Planilha Google continua como reserva ate confirmar.

Authentication > Settings > Authorized domains: conferir `pablito331.github.io` (e o dominio do Escalas) para o login Google funcionar no GitHub Pages.
