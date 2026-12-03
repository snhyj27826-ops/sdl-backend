export enum Role {
  User = 'user',
  Admin = 'admin',
  // Can see and manage party members. Created by hand on the server with
  // `node dist/cli/create-membership-admin.js`; never through registration.
  MembershipAdmin = 'membership_admin',
}
