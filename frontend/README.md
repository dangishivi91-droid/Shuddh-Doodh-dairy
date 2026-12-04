# React + Vite

This template provides a minimal setup for getting React working in Vite with HMR and some ESLint rules.

## Authentication and API

The workspace opens directly without an account-sign-in screen. Set `VITE_API_BASE_URL` if Django is not running at `http://127.0.0.1:8000`.

Start Django from the `backend` folder and Vite from the `frontend` folder. Restart both after changing their environment settings.

## Progressive Web App

The production build includes an installable web app manifest, app icons, and a service worker. Deploy the `dist` folder over HTTPS (or use `localhost` for local testing), then choose **Install app** in a supported browser. On iOS, use Safari's **Share > Add to Home Screen**.

The service worker is registered only in production builds. When offline, it displays a reconnect message; authentication and live data still require an internet connection.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://github.com/rolldown/rolldown/tree/main/packages/plugin-react)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react-swc) uses [SWC](https://github.com/vitejs/vite-plugin-react-swc)

## React Compiler

The React Compiler is not enabled on this template because of its impact on build and development performance. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
