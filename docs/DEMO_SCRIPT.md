# Show the whole project in ten minutes

For an examiner or a visitor. Everything is a labelled **SIMULATION**. The deeper crypto and stego demo with exact values
is [crypto_stego_demo_script.md](crypto_stego_demo_script.md); the version-2 script describes the older pages.

## Before they arrive

```powershell
.venv\Scripts\python.exe lead-core\backend\run_app.py --phone
```

1. Open `http://127.0.0.1:5000/app/` on the laptop and sign in once, so the pages are loaded.
2. Phone: same Wi-Fi, open the **Precog SOC** app, type the address the server printed, sign in with the **same account**.
   No phone at hand? Open `http://127.0.0.1:5000/app/mobile/defend` in a second, narrow window.
3. Windows may ask whether Python may use the network. The phone can only connect if you allow private networks.

## The ten minutes

| Time | Where | Do | Say |
|---|---|---|---|
| 0:00 | Front page `/app/` | Scroll slowly through **How it works** | "One attack from break-in to response. Precog names the next target before the attacker moves." |
| 1:00 | Front page, **Try it yourself** | Lock a message, then change one bit on the way. Hide a message in the picture, then send it as a JPEG | "Both really run in this browser. One changed bit and the message is refused; one JPEG and the hidden text is gone." |
| 2:00 | **Live console**, network `demo-6`, mode **Sandbox**, **Start** | **Initial access** on the suggested laptop. Repeat it if the attempt fails, because attempts are partly luck | "Red is what happened. Violet is what Precog expects next, with its confidence." |
| 3:00 | Phone, **Defend** | Read the forecast, tap **Shadow** or **Contain**, confirm with the fingerprint | "The laptop attacks, the phone defends. Look at the laptop: the shield closes there too." |
| 4:30 | Live console | Attack the shadowed or contained host | "A shadowed host leads the attacker into a decoy; a contained one blocks the move." |
| 5:00 | **Crypto Lab** | Press **Play** on the tour, then open **Ciphers** (the picture under ECB) and **Attacks** | "The same picture under four ciphers: under ECB you can still see it." |
| 6:30 | **Stego Lab** | Drag the before/after line, then **Detect** and **Does it survive?** | "You cannot see the difference, but these tests can." |
| 8:00 | **Forecast model → How good is it?** | Point at the chart | "2,500 new attacks on each of eight networks. Precog beats simple rules on all of them, and the line shows the best anyone could reach." |
| 9:00 | Same page, right chart | Point at **Bot** | "This detector learns only normal traffic, so new attack types are not new to it. It still misses bots, and it costs 5% false alarms." |
| 9:40 | **Audit log** | Show the verified chain | "Every step was recorded, and the record cannot be changed unnoticed." |

## Say these limits yourself

- All attacks and networks are simulated. No real computer is scanned, attacked or blocked.
- The forecast numbers say how well Precog learned these simulated attackers. They say nothing about real ones.
- The anomaly detector was tested on lab traffic (CICIDS2017). The live detector does not use it.

## If something goes wrong

- **The phone does not connect:** both devices must be on the same Wi-Fi, and Windows must allow Python on private networks.
  The narrow browser window does the same job.
- **"No attack to answer yet" on the phone:** the laptop must be signed in with the same account and have pressed **Start**.
- **The 3D view is slow on a projector:** press **Lite 2D**, or **Shift+F** for the console alone.
