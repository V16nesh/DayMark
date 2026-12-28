# Setting up "Sign in with Google"

Daymark can keep a copy of its data in the user's own Google Drive. For that,
Google has to know the app: you register it once in the Google Cloud console and
get a small file, `google-client.json`. Without that file Daymark works as usual,
only without the sign-in.

There are two parts. Start with the first one, to see whether everything works.
The second is only needed before other people use the app. Both end with a file of
the same name, so nothing in the app itself changes.

Google renames its menus now and then. The names here come from Google's
documentation as of December 2026. Nobody has gone through these steps for
Daymark yet, so what is unconfirmed is marked **Not sure**.

## 1. Try it yourself first

### Make a project and switch on Drive

1. Open <https://console.cloud.google.com/projectcreate> and sign in with your
   Google account. Enter a **Project Name**, for example "Daymark test", and click
   **Create**.
2. Open <https://console.cloud.google.com/apis/library/drive.googleapis.com>.
   Check that your new project is selected at the top, then click **Enable**.
   (By hand: Menu > **APIs & Services** > **Library**, then the Drive API.)

Google describes a billing account as optional for a project. If the console asks
for a credit card at this point, stop and check why before you enter one.

### Way A: "Personal", for you alone

This is the shortest way. There is no warning screen, nothing to publish, and the
sign-in doesn't end after 7 days. But only the Google account that made it can ever
sign in, and **a Personal project can't be changed to another kind later**. For part 2
you make a new project, so that does no harm.

1. Open <https://console.cloud.google.com/auth/overview/personal> and select your
   project.
2. Choose **Desktop app**, accept the terms and click **Continue**.
3. In the window "OAuth client created", click **Download JSON** straight away. The
   full secret can't be seen or downloaded again after you close it.
4. Go on with "Put the file in place" below.

**Not sure:** Google's pages don't say whether a Personal app may use Drive's hidden
app folder (the scope `drive.appdata`), or whether ordinary Gmail accounts can make
one. If either is refused, use way B.

### Way B: "External", in testing

Make a new project for this if you already chose Personal, and switch on Drive there
too.

1. Open <https://console.cloud.google.com/auth/overview> and click **Get started**.
2. Fill in the **App name** and the **User support email**. As the audience choose
   **External**. Enter your email address as the contact, agree to the policy, and
   click **Create**.
3. **Audience** > **Test users** > **Add users**: add your own Google address and save.
4. **Data Access** > **Add or remove scopes**: tick the one that ends in
   `/auth/drive.appdata`. If it isn't in the list, paste this into the box for adding
   scopes by hand, then save:

   ```
   https://www.googleapis.com/auth/drive.appdata
   ```

5. **Clients** > **Create client**. Application type: **Desktop app**. Give it any
   name and click **Create**.
6. Download the JSON file straight away. The full secret is only shown now. If you
   missed it, delete the client and make a new one.

While the app is in "Testing", **Google ends every sign-in after 7 days**. Daymark then
asks you to sign in again. Nothing is lost.

### Put the file in place

1. Rename the downloaded file to `google-client.json` and move it into Daymark's
   project folder, next to `package.json`.
2. Start Daymark in that folder:

   ```sh
   npm run dev
   ```

3. Open the settings. Under **Google account** there is now **Sign in with Google**.

If Daymark complains that the file has to be of the type "Desktop app", the client was
made with another type. Make a new one.

**Keep this file out of the source code.** Google's terms say that developer credentials
may not be embedded in open source projects. Git already ignores the file here, but
don't upload it by hand, send it around or paste it into an issue.

## 2. Before you share it

For other people to sign in, you need a project of the kind **External** that is
**In production**. If you used way B, you can go on with that project. Google advises
separate projects for testing and for production, though.

### What Google asks for

- **A public home page** that says what the app does and why it asks for access to
  Drive. It must be readable without signing in, and not just be a login page.
- **A privacy policy**, linked from the home page and on the same domain. Write it for
  Daymark; Google doesn't accept a template.
- Both on **a domain that you own**, confirmed in
  [Google Search Console](https://search.google.com/search-console) with the same
  Google account.

**Not sure: a free GitHub Pages address** (`yourname.github.io`). Google's rule is that
the page must not be on a platform "where you can't verify that you own your
subdomain". Search Console has ways to confirm a single web address, so it might
qualify, but Google's pages never mention GitHub. At least
[one developer reports](https://discuss.google.dev/t/google-oauth-domain-not-found-for-verified-github-pages-domain/404025)
that a confirmed `github.io` address was refused with "Domain not found". A domain of
your own is the reliable way. It costs a little each year, and GitHub Pages can show the
site under it.

### Steps

1. Do steps 1, 2, 4 and 5 of way B in the project you want to use.
2. **Branding**: under **Authorized domains** add your domain, then enter the addresses
   of the home page and the privacy policy.
3. **Audience** > **Publish app**. The status changes to **In production**. The 7-day
   limit is gone from then on. Sign in once more, because an old sign-in may still end.
4. Put the new `google-client.json` in place and build the app.
   If GitHub builds the installers for you, it needs the file too: in the repository's
   settings, add an Actions secret named `GOOGLE_CLIENT_JSON` and paste the content of
   `google-client.json` as its value. Without that secret the installers are built
   without the Google sign-in.

### Does Google have to check the app?

Google counts `drive.appdata` among its **non-sensitive** scopes. Its help page says that
apps with only such scopes don't have to go through the full verification. Without the
lighter **brand verification**, people don't see the app's name and logo when they sign
in, only the domain. That can look suspicious, so it is worth doing before you share the
app widely.

**Not sure:**

- Another Google page says that *every* app must verify its brand. The pages contradict
  each other.
- The warning about an unverified app and the limit of 100 users are described only for
  sensitive scopes. Google doesn't say outright that they never apply here.
- Google calls the home page and privacy policy required, but doesn't say whether the
  console refuses to publish without them.

The installers you build contain the client, and anyone can read it out of them. Google
expects that: it says desktop apps can't keep a secret. The rule above is about the
source code.

## Where this comes from

- [Get started with the Google Auth Platform](https://support.google.com/cloud/answer/15544987) (Personal)
- [Manage app audience](https://support.google.com/cloud/answer/15549945) (testing, production, 7 days)
- [Manage OAuth clients](https://support.google.com/cloud/answer/15549257)
- [Manage app branding](https://support.google.com/cloud/answer/15549049)
- [Home page requirements](https://support.google.com/cloud/answer/13807376) and [privacy policy requirements](https://support.google.com/cloud/answer/13806988)
- [Verification questions](https://support.google.com/cloud/answer/9110914)
- [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app)
- [OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies) and [Google APIs terms](https://developers.google.com/terms), section 4b
