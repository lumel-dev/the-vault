import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { autorizarCredenciales } from "./credentials";

export const { handlers, signIn, signOut, auth } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt" },
  secret: process.env.AUTH_SECRET,
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      // Rate limit, búsqueda y verificación: `./credentials.ts`.
      authorize: autorizarCredenciales,
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id) token.id = user.id;
      return token;
    },
    async session({ session, token }) {
      if (token.id) session.user.id = token.id as string;
      return session;
    },
  },
});
