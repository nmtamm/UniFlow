import { useEffect, useMemo, useState, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { discordMembers, getRoles, clearTempDiscordServers } from '@/services/api/projects';
import type { SocialAccount, BackendRole } from '@/types';
import { UsernameSearch } from './UsernameSearch';
import { RoleReviewModal } from './RoleReviewModal';
import { useSession } from '@/hooks/useSession';

interface DiscordRoleModalProps {
    serverId?: string;
    serverName?: string;
    platform: string;
    prefetchedMembers?: SocialAccount[];
    existingAccountIds?: string[];
    isSaving?: boolean;
    searchUsernames?: (query: string) => Promise<string[]>;
    onClose: () => void;
    onConfirm: (
        members: SocialAccount[],
        roles: Record<string, BackendRole>,
        usernames: Record<string, string>,
    ) => void;
}

export function DiscordRoleModal({
    serverId,
    serverName,
    platform,
    prefetchedMembers,
    existingAccountIds,
    isSaving = false,
    searchUsernames,
    onClose,
    onConfirm,
}: DiscordRoleModalProps) {
    const resolvedServerId = serverId ?? '';
    const [roles, setRoles] = useState<Record<string, BackendRole>>({});
    const [showReview, setShowReview] = useState(false);
    const [showCloseConfirm, setShowCloseConfirm] = useState(false);
    const [isClearing, setIsClearing] = useState(false);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);

    const membersQuery = useQuery({
        queryKey: ['discord', 'members', resolvedServerId],
        queryFn: () => discordMembers('discord', resolvedServerId),
        enabled: Boolean(resolvedServerId) && !prefetchedMembers,
    });
    const session = useSession();
    const user_id = session?.session?.member.id;
    const platformGroupName =
        platform.toLowerCase() === 'telegram' ? 'Telegram group' : 'Discord server';

    const fetchedMembers: SocialAccount[] = prefetchedMembers ?? membersQuery.data ?? [];
    const isExistingProject = existingAccountIds !== undefined;
    const members = useMemo(
        () =>
            isExistingProject
                ? fetchedMembers.filter((member) => !existingAccountIds?.includes(member.id))
                : fetchedMembers,
        [existingAccountIds, fetchedMembers, isExistingProject],
    );
    const selectedMembers = isExistingProject
        ? members.filter((member) => selectedIds.includes(member.id))
        : members;
    const [usernames, setUsernames] = useState<Record<string, string>>({});

    function updateUsername(memberId: string, username: string) {
        setUsernames((previous) => ({
            ...previous,
            [memberId]: username,
        }));
    }

    const {
        data: availableRoles = [],
    } = useQuery<BackendRole[]>({
        queryKey: ['roles'],
        queryFn: getRoles,
        enabled: !isExistingProject,
    });

    useEffect(() => {
        if ((!isExistingProject && availableRoles.length === 0) || members.length === 0) return;

        const defaultRole = isExistingProject
            ? { id: 0, name: 'member' }
            : availableRoles.find((role) => role.name.toLowerCase() === 'member') ??
            availableRoles[0];

        setRoles(previous => {
            const updated = { ...previous };
            let changed = false;

            members.forEach(member => {
                if (!updated[member.id]) {
                    updated[member.id] = defaultRole;
                    changed = true;
                }
            });

            return changed ? updated : previous;
        });
    }, [availableRoles, isExistingProject, members]);

    function updateRole(memberId: string, role: BackendRole) {
        setRoles((previous) => ({
            ...previous,
            [memberId]: role,
        }));
    }

    const usernameValues = selectedMembers
        .map((member) => usernames[member.id]?.trim().toLowerCase() ?? '')
        .filter(Boolean);

    const hasDuplicateUsernames =
        new Set(usernameValues).size !== usernameValues.length;

    const managerCount = Object.values(roles).filter(
        (role) => role?.name?.toLowerCase() === 'manager'
    ).length;

    const hasMultipleManagers = !isExistingProject && managerCount > 1;

    const hasEmptyUsernames = selectedMembers.some(
        (member) => !usernames[member.id]?.trim()
    );

    const hasNoManagers = !isExistingProject && managerCount === 0;

    const [usernameValidity, setUsernameValidity] = useState<
        Record<string, boolean>
    >({});
    const hasInvalidUsernames = selectedMembers.some(
        (member) => usernameValidity[member.id] !== true
    );
    function updateUsernameValidity(memberId: string, isValid: boolean) {
        setUsernameValidity((previous) => ({
            ...previous,
            [memberId]: isValid,
        }));
    }

    const isConfirmDisabled =
        selectedMembers.length === 0 ||
        (!prefetchedMembers && membersQuery.isLoading) ||
        hasDuplicateUsernames ||
        hasEmptyUsernames ||
        hasInvalidUsernames ||
        hasNoManagers ||
        hasMultipleManagers;

    const executeCloseAndClear = useCallback(async () => {
        if (isClearing) return;
        setIsClearing(true);
        try {
            if (!isExistingProject) {
                if (!user_id) {
                    throw new Error('User ID is not available in session');
                }
                await clearTempDiscordServers(user_id);
            }
            setShowCloseConfirm(false);
            setShowReview(false);
            setUsernames({});
            setUsernameValidity({});
            setRoles({});
            onClose();
        } finally {
            setIsClearing(false);
        }
    }, [isClearing, isExistingProject, user_id, onClose]);

    function handleClose() {
        if (!isExistingProject) {
            setShowCloseConfirm(true);
            return;
        }
        executeCloseAndClear();
    }

    // Allow pressing Enter to confirm discarding progress when the warning modal is open
    useEffect(() => {
        if (!showCloseConfirm) return;

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === 'Enter') {
                event.preventDefault();
                executeCloseAndClear();
            }
        }

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showCloseConfirm, executeCloseAndClear]);

    if (showReview) {
        return (
            <RoleReviewModal
                serverName={serverName}
                serverID={resolvedServerId}
                platform={platform}
                members={selectedMembers}
                usernames={usernames}
                roles={roles}
                onBack={() => setShowReview(false)}
                onConfirm={() => onConfirm(selectedMembers, roles, usernames)}
                onComplete={onClose}
                saveToExistingProject={isExistingProject}
                isSaving={isSaving}
            />
        );
    }

    return (
        <>
            <Modal
                open
                onClose={handleClose}
                icon="users"
                iconStyle="solid"
                title={isExistingProject ? 'Select project members' : 'Confirm member roles'}
                subtitle={
                    isExistingProject
                        ? `Choose new members from ${serverName ?? `your ${platformGroupName}`} and match their UniFlow accounts.`
                        : `Assign project roles to members of ${serverName ?? `your ${platformGroupName}`}.`
                }
                maxWidth={680}
                footer={
                    <>
                        <Button onClick={handleClose}>
                            Cancel
                        </Button>

                        <Button
                            variant="dark"
                            disabled={isConfirmDisabled}
                            onClick={() => setShowReview(true)}
                        >
                            Review assignments →
                        </Button>
                    </>
                }
            >
                {!prefetchedMembers && membersQuery.isLoading && (
                    <div className="text-muted">
                        Loading Discord members...
                    </div>
                )}

                {!prefetchedMembers && membersQuery.error && (
                    <div className="form-error">
                        {membersQuery.error.message || 'Failed to retrieve Discord members.'}
                    </div>
                )}

                {(prefetchedMembers || membersQuery.data) && members.length === 0 && (
                    <div className="text-muted">
                        {isExistingProject
                            ? `No new members were found in this ${platformGroupName}.`
                            : `No members found in this ${platformGroupName}.`}
                    </div>
                )}
                {hasNoManagers && (
                    <div className="form-error">
                        At least one member must be assigned the manager role.
                    </div>
                )}
                {hasDuplicateUsernames && (
                    <div className="form-error">
                        Each member must have a unique username.
                    </div>
                )}
                {hasEmptyUsernames && (
                    <div className="form-error">
                        All members must have a username.
                    </div>
                )}
                {hasMultipleManagers && (
                    <div className="form-error">
                        Only one member can be assigned the manager role.
                    </div>
                )}
                {hasInvalidUsernames && (
                    <div className="form-error">
                        Please select a username from the dropdown for every member.
                    </div>
                )}
                {isExistingProject && members.length > 0 && (
                    <p className="text-sm text-muted">
                        Select members to add. Each must match an existing UniFlow username.
                    </p>
                )}
                {members.length > 0 && (
                    <div className="stack">
                        <div className="check-item done">
                            <span className="check-bullet">✓</span>
                            <div>
                                <strong>UniFlow bot connected!</strong>
                                <div className="text-sm text-muted">
                                    {members.length} {isExistingProject ? 'new ' : ''}members retrieved.
                                    {isExistingProject
                                        ? ' Select the members to add.'
                                        : ' Please assign their project roles.'}
                                </div>
                            </div>
                        </div>

                        <div className="stack-sm">
                            {members.map((member) => {
                                const name = member.name ?? "Unknown";
                                const memberRoles = member.roles?.join(', ') ?? 'No roles';

                                return (
                                    <div
                                        key={member.id}
                                        className="participant-row"
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '10px',
                                        }}
                                    >
                                        <div>
                                            <div className="participant-name">{name}</div>
                                            <div className="text-muted" style={{ fontSize: 11 }}>
                                                {memberRoles}
                                            </div>
                                        </div>

                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                marginLeft: 'auto',
                                                gap: '10px',
                                            }}
                                        >
                                            <div>
                                                <UsernameSearch
                                                    memberId={member.id}
                                                    value={usernames[member.id] ?? ''}
                                                    onChange={(username) =>
                                                        updateUsername(member.id, username)
                                                    }
                                                    onValidChange={(isValid) =>
                                                        updateUsernameValidity(member.id, isValid)
                                                    }
                                                    searchUsernames={searchUsernames}
                                                />
                                            </div>

                                            {isExistingProject ? (
                                                <input
                                                    type="checkbox"
                                                    aria-label={`Add ${name}`}
                                                    checked={selectedIds.includes(member.id)}
                                                    onChange={(event) =>
                                                        setSelectedIds((previous) =>
                                                            event.target.checked
                                                                ? [...previous, member.id]
                                                                : previous.filter((id) => id !== member.id)
                                                        )
                                                    }
                                                />
                                            ) : (
                                                <select
                                                    aria-label={`Role for ${name}`}
                                                    value={
                                                        availableRoles.find(
                                                            role => role.id === roles[member.id]?.id
                                                        )?.name ?? ''
                                                    }
                                                    onChange={(e) => {
                                                        const selectedRole = availableRoles.find(
                                                            role => role.name === e.target.value
                                                        );
                                                        if (selectedRole) {
                                                            updateRole(member.id, selectedRole);
                                                        }
                                                    }}
                                                >
                                                    <option value="" disabled>Select role</option>
                                                    {availableRoles.map((role) => (
                                                        <option key={role.id} value={role.name}>
                                                            {role.name.charAt(0).toUpperCase() +
                                                                role.name.slice(1)}
                                                        </option>
                                                    ))}
                                                </select>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </Modal>

            {showCloseConfirm && (
                <Modal
                    open
                    onClose={() => !isClearing && setShowCloseConfirm(false)}
                    icon="exclamation-triangle"
                    iconStyle="solid"
                    title="Discard unsaved progress?"
                    subtitle="Your assigned roles and matched usernames will not be saved."
                    maxWidth={440}
                    footer={
                        <>
                            <Button
                                disabled={isClearing}
                                onClick={() => setShowCloseConfirm(false)}
                            >
                                Back to edit
                            </Button>
                            <Button
                                variant="dark"
                                disabled={isClearing}
                                onClick={executeCloseAndClear}
                            >
                                {isClearing ? 'Discarding...' : 'Discard & Exit (Enter)'}
                            </Button>
                        </>
                    }
                >
                    <p className="text-sm text-muted">
                        If you leave now, the temporary {platformGroupName} connection data will be cleared and you will need to start over.
                    </p>
                </Modal>
            )}
        </>
    );
}