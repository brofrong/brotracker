import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
} from "@astryxdesign/core/DropdownMenu";
import { useTranslation } from "react-i18next";

import {
	type ColumnId,
	OPTIONAL_COLUMN_IDS,
	type OptionalColumnId,
} from "./torrent-filters";

/** Menu of the detailed table's optional columns. */
export function ColumnPicker({
	columns,
	onChange,
}: {
	columns: readonly ColumnId[];
	onChange: (columns: ColumnId[]) => void;
}) {
	const { t } = useTranslation("transfers");

	const toggle = (id: OptionalColumnId, isVisible: boolean) =>
		onChange(
			isVisible ? [...columns, id] : columns.filter((item) => item !== id),
		);

	return (
		<DropdownMenu
			button={{ label: t("columnPicker"), size: "sm", variant: "ghost" }}
		>
			{OPTIONAL_COLUMN_IDS.map((id) => (
				<DropdownMenuCheckboxItem
					key={id}
					label={t(`columns.${id}`)}
					onChange={(isVisible) => toggle(id, isVisible)}
					value={columns.includes(id)}
				/>
			))}
		</DropdownMenu>
	);
}
