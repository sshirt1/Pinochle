# Clabyosh Pinochle

Four-handed partnership pinochle, played the family way (Lawndale "clabyosh" rules):
the auction goes around **once**, the dealer bids last, and if everyone passes the dealer
is stuck at 170.

You can play it in the browser on a phone or a computer:

- **Solo**: you and three computer players.
- **Online**: one person hosts a room and shares a link. Up to 4 people join from their
  own phones or computers. Empty seats can be filled with computer players. For example,
  two people sitting South and North can partner up against two bots.
- **Camera and mic (optional)**: turn on your camera and your video shows in place of
  your avatar at the table. Turn on your mic to talk to the table.
- **Helper panel** (💡), with two switches you can turn on or off:
  - *Show bid suggestions*: a recommended bid using the family conventions (partner,
    selfish, option and saving bids), with the reasoning spelled out. It also reads
    your partner's signal.
  - *Show & highlight my meld*: lists your meld and highlights those cards in your hand.
    It also shows your "contributable points" (meld + 20 per ace) and what each suit
    would be worth as trump.

## Running it

It's a static site with no build step and no server code.

```bash
python3 -m http.server 8080   # then open http://localhost:8080
```

Engine tests (Node 18+):

```bash
npm test
```

## Hosting on GitHub Pages

1. Push this folder to a GitHub repository.
2. In the repo, open **Settings → Pages → Build and deployment**. Choose **Deploy from a branch**,
   then the `main` branch and the `/ (root)` folder.
3. After a minute the game is live at `https://<user>.github.io/<repo>/`.

## How online play works

GitHub Pages can only serve static files, so the game runs **in the host's browser**.
Other players connect straight to the host over WebRTC, using [PeerJS](https://peerjs.com).
PeerJS's free public broker is only used to introduce the browsers to each other.
Video and audio also go directly between players.

- The host must **keep their tab open**. If the host leaves, the game ends.
- If another player drops, a computer plays their seat. They can reload the page and
  join again with the same code to take their seat back. Their browser remembers them.
- A new person can join mid-game by taking over a computer player's seat.
- Each player only receives their own cards, so other hands can't be read from the browser.

## Code layout

| File | What it does |
|---|---|
| `js/cards.js` | Deck, dealing three at a time, sorting |
| `js/meld.js` | Meld rules (categories A, B, C) and contributable points |
| `js/rules.js` | Legal plays (follow suit, must beat, must trump), trick winner, scoring, money |
| `js/advisor.js` | Hand evaluation and bid suggestions using the conventions |
| `js/bot.js` | Computer player |
| `js/game.js` | Game state machine (runs on the host) |
| `js/net.js` | PeerJS host and client |
| `js/media.js` | Camera and mic mesh |
| `js/main.js` | UI |

## House rules (confirmed)

- **Pack** counts only when it's in trump. In any other suit, its king and queen are just a marriage.
- **Double sets** (double aces, kings and so on) score twice the single value. Double pinochle is the exception at 140.
- **Out of the led suit**: you must trump, over-trumping if you can. If you can't beat the trump already played, you still have to play a trump.
- **No tricks, no meld**: a team that wins no tricks scores 0 for its meld.
- **Dealer's partner** may only bid 150/160 with a real opener (80+ in meld and aces).
- **Bidders out**: if both teams pass 1000 in the same hand, the bidding team wins. Near the end, the bid suggestions and the computer players stretch their bids.

## Computer players

- **Bidding** follows the family conventions. The card-point estimate behind it was fitted
  from thousands of simulated hands. In simulated games the bidding team makes its bid
  about 90% of the time. Most misses are a dealer forced to take it at 170.
- **Card play** remembers every card played and every card shown in meld. It works out
  who is out of a suit or out of trump, and uses the must-beat rule to work out who can't
  hold higher cards.
- **Close decisions**: before playing, it imagines the unseen cards dealt out many
  different ways that fit what it knows. It plays each layout out and picks the card
  that scores best for its team.
