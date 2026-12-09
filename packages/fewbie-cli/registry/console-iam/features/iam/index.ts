export { IamUsersPage } from "../iam-users/iam-users-page";
export type { IamUserAction, IamUsersLabels, IamUsersPort, IamUsersProps } from "../iam-users/types";
export { IamRolesPage } from "../iam-roles/iam-roles-page";
export type {
  IamPermissionGroupOption,
  IamRole,
  IamRoleAction,
  IamRoleDetail,
  IamRoleInput,
  IamRolesLabels,
  IamRolesPort,
  IamRolesProps,
} from "../iam-roles/types";
export { IamPermissionsPage } from "../iam-permissions/iam-permissions-page";
export type {
  IamPermission,
  IamPermissionAction,
  IamPermissionInput,
  IamPermissionPage,
  IamPermissionQuery,
  IamPermissionWrite,
  IamPermissionsLabels,
  IamPermissionsPort,
  IamPermissionsProps,
} from "../iam-permissions/types";
export { IamPermissionGroupsPage } from "../iam-permission-groups/iam-permission-groups-page";
export { IamPermissionGroupDetailPage } from "../iam-permission-groups/iam-permission-group-detail-page";
export type {
  IamGroupPermission,
  IamGroupPermissionInput,
  IamNavPlacement,
  IamPermissionGroup,
  IamPermissionGroupAction,
  IamPermissionGroupDetail,
  IamPermissionGroupDetailProps,
  IamPermissionGroupInput,
  IamPermissionGroupsLabels,
  IamPermissionGroupsPort,
  IamPermissionGroupsProps,
} from "../iam-permission-groups/types";
export { IamOAuthClientsPage } from "../iam-oauth-clients/iam-oauth-clients-page";
export type {
  IamOAuthClient,
  IamOAuthClientAction,
  IamOAuthClientInput,
  IamOAuthClientsLabels,
  IamOAuthClientsPort,
  IamOAuthClientsProps,
} from "../iam-oauth-clients/types";
export type { IamUser, IamUserInput, IamUserPage, IamUserQuery, IamUserStatus } from "../../lib/iam-types";
export { userDisplayName } from "../../lib/iam-types";
// DTO ↔ module-type mappings are the host transport's shape layer (ADR-084);
// the host owns the wire call, so the transforms are part of this entry.
export {
  fromGroupOptionRow,
  fromGroupPermissionRow,
  fromPermissionGroupDetailRow,
  fromPermissionGroupRow,
  fromPermissionRow,
  fromRoleDetailRow,
  fromRoleRow,
  fromUserRow,
  toCreatePermissionGroupInput,
  toCreatePermissionInput,
  toCreateRoleInput,
  toCreateUserInput,
  toReplaceGroupPermissionsPayload,
  toReplaceRoleGroupsPayload,
  toUpdatePermissionGroupInput,
  toUpdateRoleInput,
  toUpdateUserInput,
} from "../../lib/mapping";
