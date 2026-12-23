# Show the whole project in ten minutes

For an examiner or a visitor. Everything is a labelled **SIMULATION**. The deeper crypto and stego demo with exact values
is [crypto_stego_demo_script.md](crypto_stego_demo_script.md); the version-2 script describes the older pages.

## Before they arrive

Use the hosted site for a demo with phones, because a phone installs the app, uses the fingerprint and gets notifications
only from an `https` address: `https://precog-soc.onrender.com/app/`. **Open it ten minutes early**: the free host sleeps
and needs about a minute to wake up. It also forgets everything when it sleeps, so set up the phone after that.

1. Laptop: open the hosted site and sign in.
2. Phone: on the laptop choose **Phone app** and scan the code beside it. Sign in with the **same account**.
3. Phone, card **Set up this phone**: **Install**, then open the app from the home screen, then turn on the fingerprint
   and the notifications.

No internet? Start the server on the laptop. Everything works in its browser, and a narrow second window with
`http://127.0.0.1:5000/app/mobile/defend` plays the phone:

```powershell
.venv\Scripts\python.exe lead-core\backend\run_app.py
```

## The ten minutes

| Time | Where | Do | Say |
|---|---|---|---|
| 0:00 | Front page `/app/` | Scroll slowly through **How it works** | "One attack from break-in to response. Precog names the next target before the attacker moves." |
| 0:45 | **Live console**, network `demo-6`, mode **Sandbox**, **Start** | **Initial access** on the suggested laptop. Repeat it if the attempt fails, because attempts are partly luck | "Red is what happened. Violet is what Precog expects next." |
| 1:30 | Side panel, **Forecast** | Point at **Why ...?** | "Not only a percentage: it is easier to reach, more valuable, or attacked more often before. These three numbers are the calculation itself." |
| 2:15 | Phone | Show the notification, open it, tap **Contain**, confirm with the fingerprint | "The laptop attacks, the phone defends. Without my fingerprint the server refuses. Look at the laptop: the shield closes there too." |
| 3:15 | Phone, airplane mode on | Open the app again, then airplane mode off | "It still opens and shows the last data. It does not offer to defend, because nothing could arrive." |
| 3:45 | Phone, Home, **Secret photo**; laptop, **Stego Lab**, **From a phone** | Take a photo, **Hide it simply**, send it. Let them guess, then **Show the truth**. Send one more **in disguise** | "The first one is caught. The second one usually gets past all six tests." |
| 5:15 | **Crypto Lab** | **Ciphers** (the picture under ECB), then one attack | "The same picture under four ciphers: under ECB you can still see it." |
| 6:00 | **Class game**, **Open a room** (3 rounds, 25 s), **Full screen** | Everybody scans the code and joins. **Start the game** | "Where does the attacker go next? Vote. Precog answers the same question." |
| 9:00 | Game over | Read the result: class against Precog | "Guessing blindly is right one time in four. Precog is right a bit more than four times in ten, and so is a careful player." |
| 9:30 | **Forecast model**, **How good is it?** | Point at the chart | "2,500 new attacks on each of eight networks, next to simple rules and the best anyone could reach." |

Longer version: the front page's **Try it yourself**, **Stego Lab**, **Does it survive?**, the anomaly detector on
**How good is it?** and the **Audit log**.

## Say these limits yourself

- All attacks and networks are simulated. No real computer is scanned, attacked or blocked.
- The forecast numbers say how well Precog learned these simulated attackers. They say nothing about real ones.
- The anomaly detector was tested on lab traffic (CICIDS2017). The live detector does not use it.

## If something goes wrong

- **The class cannot open the code:** the address must be the hosted one. A code from `127.0.0.1` works only on the laptop,
  and the page says so.
- **Notifications do not come:** open the phone app once. After the server slept, it registers again by itself.
- **A phone lost its place in the game:** opening the code again brings the same player back while the room is open.
- **"No attack to answer yet" on the phone:** the laptop must be signed in with the same account and have pressed **Start**.
- **The 3D view is slow on a projector:** press **Lite 2D**, or **Shift+F** for the console alone.
