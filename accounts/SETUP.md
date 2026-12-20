# Bila Cuti staff management

The current app uses Firestore for membership. The previous Apps Script service is retired. Do not deploy it. If you deployed an earlier version, archive that deployment.

1. Review and publish the repository's firestore.rules in the Bila Cuti test project. Preserve any unrelated rules.
2. Sign in as an existing administrator and open Staff → Team code. Share the code privately. A new staff member registers with their name, PIN and code. Anyone already waiting for activation should sign in with the same name and PIN and enter the code once. Existing active members sign in as usual.
3. Use Staff → Record existing leave to enter already approved dates for a registered staff member, including past dates. The app skips dates already covered by pending or approved bookings.
4. Use Staff → expand a name → Delete staff to revoke access. Confirm with DELETE and your admin password. The app removes leave from today forward and keeps earlier history. If interrupted, choose Retry deletion. The account is blocked in the app. The Firebase Authentication record remains, so that login name stays reserved.
5. Change the team code if someone outside the team has it. A person with the current code can register a new account. Use dummy data until the team workflow has been tested.
