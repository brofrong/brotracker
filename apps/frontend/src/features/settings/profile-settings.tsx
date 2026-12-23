"use client";

import { Avatar } from "@astryxdesign/core/Avatar";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { useQuery } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { useTranslation } from "react-i18next";

import { authClient, signOutAndRedirect } from "#/shared/lib/auth-client";

import { SettingsPage, SettingsPending } from "./settings-page";

export function ProfileSettings() {
	const { t } = useTranslation("settings");
	const sessionQuery = useQuery({
		queryKey: ["auth", "session"],
		queryFn: async () => {
			const result = await authClient.getSession();
			if (result.error) {
				throw new Error(result.error.message || t("account.sessionLoadFailed"));
			}
			return result.data;
		},
	});
	const user = sessionQuery.data?.user;

	return (
		<SettingsPage
			title={t("sections.profile")}
			description={t("account.description")}
		>
			{sessionQuery.isLoading || sessionQuery.isError ? (
				<SettingsPending
					error={sessionQuery.error}
					errorTitle={t("account.userLoadFailed")}
				/>
			) : (
				<Card elevation="low" padding={5} width="100%">
					<HStack gap={4} vAlign="center" width="100%" wrap="wrap">
						{user ? (
							<>
								<Avatar
									name={user.name}
									src={user.image ?? undefined}
									size="lg"
								/>
								<StackItem size="fill">
									<VStack gap={0.5}>
										<Text type="large" weight="semibold">
											{user.name}
										</Text>
										<Text color="secondary">{user.email}</Text>
									</VStack>
								</StackItem>
							</>
						) : (
							<StackItem size="fill">
								<Banner
									status="warning"
									title={t("account.userNotFoundTitle")}
									description={t("account.userNotFoundDescription")}
								/>
							</StackItem>
						)}
						<Button
							clickAction={() => signOutAndRedirect()}
							icon={<LogOut size={16} />}
							label={t("account.signOut")}
							type="button"
							variant="secondary"
						/>
					</HStack>
				</Card>
			)}
		</SettingsPage>
	);
}
