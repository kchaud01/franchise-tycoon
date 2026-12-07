# Franchise Tycoon

A stadium-district sim driven by your Sleeper fantasy football league.

## Solo play

Open `dist/franchise-tycoon.html` in a browser. Enter a Sleeper username or play the demo league. Nothing to install.

## Game Day, League and Hot Mic

The **Game Day** tab has two sub-tabs:

- **This Week**: your next game. Set ticket prices, pick a promotion and open the gates.
- **Season Ledger**: your season at a glance, weekly net, every game day's report and your milestones.

The **League** tab is about everyone:

- **This Week**: the Daily Herald, who's favoured in every matchup (live scores while games are on), and last week's finals.
- **The Race**: playoff, top-seed and last-place odds from 5,000 simulated finishes, and franchise values. Tap a franchise to visit its city.
- **Legacy**: champions and top four year by year, trophy case, records book, all-time standings and hall of shame, from your league's past seasons on Sleeper.

The **Hot Mic** tab is the league's podcast. Tapping your Broadcast Center on the map opens it.

- **Episodes**: an automatic episode after every finished week, plus everything you have published. In league mode Hot Mic is the commissioner's show: see [Hot Mic in league mode](#hot-mic-in-league-mode).
- **Create** (solo, or the commissioner in league mode): make an episode of *Hot Mic*. Pick up to three hosts, the kinds of segment, a length and a tone, tick the storylines you want, and the script is written from your league's real numbers. Edit it, play it, then publish it. The hosts use the most natural voices your browser has: Microsoft Edge's "Natural" voices sound the most human, and on a Mac you can add Premium voices in System Settings › Accessibility › Spoken Content. "Copy Claude's prompt" gives you everything needed to have Claude write the script instead.
- **ElevenLabs voices** (solo): open any episode and paste your own ElevenLabs API key in the "ElevenLabs voices" card under the player, then pick a voice for Rex, Penny and Dusty. The key stays in your browser.

## League mode

League mode puts every owner in one shared game and posts a weekly table of bonus points for the commissioner to add to fantasy scores in Sleeper. It needs the small server in this folder running somewhere every owner can reach.

### Run it

Needs Node.js 18 or newer. No packages to install.

```bash
npm start
```

Then open `http://localhost:8787`. The setup screen now offers **Start a league season (commissioner)**.

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | Port to listen on | `8787` |
| `DATA_FILE` | Where league state is saved | `data/leagues.json` |
| `CREATE_KEY` | If set, creating a league requires this key | none |
| `DEMO` | Set to `1` to allow demo leagues with a hand-moved clock | off |
| `ELEVENLABS_API_KEY` | Lets the commissioner voice Hot Mic episodes with ElevenLabs for the whole league | none |

### Hot Mic in league mode

The commissioner runs Hot Mic for the league. Owners get the Hot Mic tab as a listening room with the episodes the commissioner has published, and no Create sub-tab.

1. **Give the server a key.** Create an API key at elevenlabs.io (Developers › API Keys) with Text to Speech and Voices read access, and set it as `ELEVENLABS_API_KEY` where the server runs. Restart the server. The key never reaches a browser.
2. **Pick the voices.** On Hot Mic, open any episode. The **League voices (ElevenLabs)** card under the player lists the account's voices (**Load my voices**), plays a sample line per host (**Test**), and sets the model and a monthly character budget. The budget defaults to 10,000, the free plan's monthly credits.
3. **Publish each week.** After every finished week a draft episode appears on your Hot Mic marked *Draft · only you see this*. Open it and press **Publish and voice it**, or write your own on Create and tick **Voice it with ElevenLabs** before publishing. The server reads every line once (a 90-second episode is about 1,200 characters) and stores the MP3s in an `audio` folder next to `DATA_FILE`. Every owner then plays the same audio, so listening costs nothing.

If voicing fails (out of credits, a bad key) the episode says why, and owners hear their own browser's voices until it is voiced. On Cloud Run, voicing keeps running after the button press, so deploy with `--no-cpu-throttling` if you use it.

### Put it online

Owners need a public address. Any host that runs a long-lived Node process works. Two things matter:

- **Keep the data file.** Point `DATA_FILE` at storage that survives restarts (a mounted disk or volume). If the file is lost, the league season is lost.
- **Set `CREATE_KEY`** on a public server so strangers cannot create leagues on it.

A `Dockerfile` is included for hosts that deploy from one.

### Deploy to Google Cloud Run

Cloud Run runs the container and scales to zero when nobody is playing. League state lives in a Cloud Storage bucket mounted at `/data`, so it survives restarts. Keep `--max-instances 1`: the server is the only writer of `leagues.json`.

From Google Cloud Shell, in this folder (replace `PROJECT` and choose your own `CREATE_KEY`):

```bash
gcloud config set project PROJECT
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
gcloud storage buckets create gs://PROJECT-franchise-tycoon --location=us-central1
gcloud storage buckets add-iam-policy-binding gs://PROJECT-franchise-tycoon --member="serviceAccount:$(gcloud projects describe PROJECT --format='value(projectNumber)')-compute@developer.gserviceaccount.com" --role=roles/storage.objectUser
gcloud run deploy franchise-tycoon --source . --region us-central1 --allow-unauthenticated --max-instances 1 --execution-environment gen2 --set-env-vars CREATE_KEY=your-secret,DATA_FILE=/data/leagues.json,ELEVENLABS_API_KEY=your-elevenlabs-key --add-volume name=data,type=cloud-storage,bucket=PROJECT-franchise-tycoon --add-volume-mount volume=data,mount-path=/data
```

To ship an update, run the last command again. Settings, the server key and the data bucket carry over between deploys.

### Automatic deploys

`cloudbuild.yaml` builds the image and rolls the service onto it. To run it on every push to `main`:

1. Connect the GitHub repository to Cloud Build once, in the console: Cloud Build → Triggers → **Connect repository** → GitHub (Cloud Build GitHub App), and select the repository. Skip the "create a trigger" step at the end.
2. Create the trigger:

```bash
gcloud builds triggers create github --name=deploy-main --repo-owner=OWNER --repo-name=REPO --branch-pattern='^main$' --build-config=cloudbuild.yaml --service-account="projects/PROJECT/serviceAccounts/$(gcloud projects describe PROJECT --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
```

3. Deploy the current code straight away: `gcloud builds triggers run deploy-main --branch=main`.

### Lost your commissioner link?

The browser you created the league in remembers it: open the site there and it goes straight into the league. Otherwise, print it from the league data (Cloud Run setup above; replace the bucket and domain with yours):

```bash
gcloud storage cat gs://PROJECT-franchise-tycoon/leagues.json | python3 -c "import json,sys; d=json.load(sys.stdin); [print(lg['data']['name'], '-> https://YOUR-DOMAIN/#'+t) for lg in d['leagues'].values() for t,w in lg['tokens'].items() if w.get('admin')]"
```

### How a season runs

1. The commissioner creates the league season from their Sleeper username, sets the rules, and sends each owner their private link from the Admin tab. A link is that owner's login.
2. Every franchise starts level at the next unplayed week. Past weeks are not replayed.
3. Each week is open for building, ticket prices and promotions until the lock (default Thursday 8:00 PM Eastern). After that nothing can change.
4. When Sleeper finalizes the week, every franchise settles at once and the Bonus tab posts the table.
5. The commissioner adds those points to the following week's scores in Sleeper. The Bonus tab shows that week's matchups with bonuses applied and flags any result the bonus changes.

### Two league formats

The commissioner picks one on the Admin tab and can change it later.

- **Sim standings only.** Fantasy scores are never touched. The season ledger (revenue, costs, profit) is the scoreboard, ranked by season profit or franchise value, and the commissioner can name a prize for the sim champion.
- **Bonus points.** The sim awards a capped, sliding-scale bonus each week. The Admin tab has a score sheet that works out every team's new score, lets the commissioner change any bonus, and copies the list to enter in Sleeper. Sleeper's API is read-only, so entering them is always manual.

### How bonus points are decided

Each owner is compared with an auto-pilot owner who had the same fantasy result that week. The **edge** is how much more the owner's franchise earned than that auto-pilot, as a percentage. Ranking by edge rewards sim decisions and not the fantasy score. The sim always runs on raw Sleeper scores, so bonuses never feed back into it.

**Visiting fans.** On an away week a share of your fanbase travels (more with high hype, a Transit Hub and a win streak). They only get seats the home crowd left empty. The share of the building they fill cuts the bonus the home owner brings into that matchup, up to the commissioner's limit. A full house keeps them out.

**Trades.** Completed Sleeper trades change fan mood in the week they happen: acquiring high scorers lifts hype, the home crowd and jersey sales; trading them away does the opposite. The side that gained star power also pays the other a transfer fee in sim cash, the trade makes the league news, and the city shows it (a welcome banner, or fans protesting outside the stadium).

**Matchup wagers.** Before the first points are scored, challenge your real opponent to a sim-cash bet on the fantasy result. The server settles it from Sleeper.

**Rail links.** Two owners with level 2 Transit Hubs can build a line between their cities for $250k each. Both earn weekly tourism from the other's fans, and twice as many fans travel when they play each other.

Transfer fees, wagers and rail tourism count in the sim standings but never in bonus points.

**Mini-games.** Every building has a short arcade game. Each owner gets three tries per building per week, and the best medal lifts that building by 4%, 7% or 10% on the next game day. Scores are reported by each owner's own browser, so the commissioner can switch the boost off on the Admin tab and leave the games as bragging rights.

**City looks.** Each owner picks two team colours and a setting (Metro, Mountain, Riverside or Beachfront) from Menu → Customize city. Looks never affect the rules.

**Visiting other cities.** On the League tab, tap any franchise to see that owner's city. Tap a building there to play its mini-game as a visitor: for fun only, nothing is recorded for either owner.

Commissioner settings (Admin tab): maximum points per week, the most a visiting crowd can cut a home owner's bonus, who is paid (everyone above last place, top half, or top three), playoff start week, last week of the season, whether bonuses apply in the playoffs, and the lock day and hour.

## Development

See `CLAUDE.md`.
