import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Relative base works for user pages and project pages, regardless of repository name.
export default defineConfig({base:'./',plugins:[react()]});
