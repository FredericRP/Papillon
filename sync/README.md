# Synchro Pronote → Google Agenda

Programme indépendant de l'app Papillon, qui synchronise l'emploi du temps et les devoirs des enfants avec l'agenda familial. Le plan complet est dans le projet Claude (« plan-synchro-pronote-google-agenda.md »).

**Étape actuelle : test de connexion Pronote** (`spike.mjs`). Il vérifie trois choses depuis le serveur Hostinger :

1. Pronote accepte la connexion depuis l'adresse IP du serveur ;
2. le rattachement par QR code fonctionne et le jeton se renouvelle bien d'une connexion à l'autre ;
3. l'emploi du temps et les devoirs remontent correctement (cours annulés, contrôles…).

Rien n'est encore écrit dans Google Agenda.

## Ce que le test laisse derrière lui

- Dans Pronote, un appareil nommé **« Synchro agenda famille »** apparaît dans la liste des appareils de l'enfant. On peut le supprimer depuis Pronote web à tout moment.
- Sur le serveur, le dossier `state/` (droits `600`, jamais commité) contient le jeton Pronote et une copie des données lues. Aucun mot de passe n'est stocké.

## Installation sur Hostinger (SSH)

1. Dans hPanel : **Avancé → Accès SSH**, activer l'accès et noter l'hôte, le port et l'utilisateur, puis se connecter :
   `ssh -p <port> <utilisateur>@<hôte>`
2. Récupérer uniquement le dossier `sync/` du fork :
   ```sh
   git clone --depth 1 --filter=blob:none --sparse -b claude/project-thread-482mau https://github.com/FredericRP/Papillon.git ~/papillon-sync-src
   cd ~/papillon-sync-src && git sparse-checkout set sync && cd sync
   ```
3. Trouver Node.js : en SSH, Hostinger ne le met pas dans le `PATH`. Il se trouve en général ici (prendre la version la plus récente) :
   ```sh
   ls -d /opt/alt/alt-nodejs*/root/usr/bin
   export PATH=/opt/alt/alt-nodejs22/root/usr/bin:$PATH   # adapter le numéro de version
   node --version                                          # 18.18 minimum
   ```
4. Installer les dépendances : `npm ci --omit=dev`

## Rattacher un enfant (à faire au moment du test)

1. Sur **Pronote web**, connecté avec le compte de l'enfant (par l'ENT si besoin) : cliquer sur l'icône QR code en haut de la page (« Code QR pour l'application mobile »), choisir un **code PIN à 4 chiffres**, puis afficher le QR code. Il n'est valable que quelques minutes.
2. Donner le QR code au script, au choix :
   - scanner le QR code avec l'appareil photo du téléphone, copier le texte obtenu (il commence par `{"jeton":`) et le coller quand le script le demande :
     `node spike.mjs enroll --child alice`
   - ou faire une capture d'écran, la déposer sur le serveur (gestionnaire de fichiers hPanel) et lancer :
     `node spike.mjs enroll --child alice --qr-image ~/qr-alice.png`
     Supprimer la capture ensuite.
3. Le script demande le code PIN. Si Pronote exige en plus la double authentification de l'élève, il demande aussi ce code.

## Vérifier la connexion et les données

```sh
node spike.mjs check --child alice --rotation-test --from 2027-01-04
```

- `--rotation-test` se reconnecte une deuxième fois avec le nouveau jeton, pour vérifier qu'il se renouvelle bien ;
- `--from` donne la semaine à lire (par défaut la semaine en cours), et `--weeks` le nombre de semaines (2 par défaut, 6 au maximum).

Le script affiche l'IP sortante du serveur, l'identité du compte et, semaine par semaine, les cours (salle, annulations, contrôles) et les devoirs. Le détail complet est enregistré dans `state/alice-<date>.json`. Le résultat affiché ne contient aucun jeton et peut être recopié tel quel dans le fil du projet.

Autres commandes : `node spike.mjs list` (enfants rattachés), `DEBUG=1 node spike.mjs check …` (détail technique d'une erreur).

## En cas d'erreur

| Message | Que faire |
|---|---|
| « Pronote a suspendu l'adresse IP de ce serveur » | Ne pas relancer pendant au moins 30 minutes. Si l'erreur revient, Hostinger ne convient pas : on passe au repli (Raspberry Pi à la maison). |
| « le code PIN est faux, ou le QR code a expiré » | Générer un nouveau QR code et recommencer. |
| « Pronote demande de choisir un nouveau mot de passe… » | Se connecter une fois sur Pronote web avec le compte de l'enfant, terminer l'étape demandée, puis recommencer. |
| « Échec d'authentification » lors d'un `check` | Le jeton n'est plus valable (appareil supprimé dans Pronote, mot de passe changé) : refaire `enroll`. |

## Tests

`npm test` (sans réseau, à partir de données Pronote fictives).
